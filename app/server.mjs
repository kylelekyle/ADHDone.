import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { plannerFile, previousKey } from './upgrade.mjs';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { changeState, repriceHolidays, defaults, collections } from './public/model.mjs';
import { initPlannerAlerts, processPlannerAlerts, initBillAlerts, processBillAlerts, processSms, smsConfigured, testNotification } from './sms.mjs';
import { snapshots } from './backups.mjs';
import { extendReminders } from './public/repeats.mjs';
import { dateInZone } from './public/pay.mjs';
import { calendarIcs, shiftsCsv } from './exports.mjs';

const password = process.env.ADHDONE_PASSWORD ?? process.env[previousKey];
if (!password || password.trim().length < 12 || password.length > 256) {
  throw Error('Set ADHDONE_PASSWORD in planner.env to a private password of 12–256 characters and redeploy the project.');
}
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';
const cookieFlags = 'Path=/; HttpOnly; SameSite=Strict' + (process.env.SECURE_COOKIE === 'true' ? '; Secure' : '');
const dir = process.env.DATA_DIR || './data';
mkdirSync(dir, {recursive:true, mode:0o700});
const db = new DatabaseSync(plannerFile(dir));
db.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS shifts (id TEXT PRIMARY KEY, title TEXT, series TEXT, date TEXT, start TEXT, end TEXT, rateCents INTEGER, breakMinutes INTEGER);
  CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, title TEXT, series TEXT, dueMs INTEGER, category TEXT, done INTEGER, sms INTEGER, smsStatus TEXT, shiftId TEXT, leadMinutes INTEGER);
  CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY, title TEXT, series TEXT, date TEXT, amount INTEGER);
  CREATE TABLE IF NOT EXISTS bills (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, amount INTEGER NOT NULL, date TEXT NOT NULL,
    frequency TEXT NOT NULL, until TEXT, phone INTEGER NOT NULL, monthEnd INTEGER NOT NULL, anchorDay INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS billEvents (
    id TEXT PRIMARY KEY, billId TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, amount INTEGER,
    UNIQUE (billId, date)
  );
  CREATE INDEX IF NOT EXISTS due ON reminders(smsStatus, done, dueMs);
  UPDATE reminders SET smsStatus='failed' WHERE smsStatus='sending';
`);
// Existing bills stay manual unless their schedule is explicitly changed.
if (!db.prepare('PRAGMA table_info(bills)').all().some(c => c.name === 'directDebit')) {
  db.exec('ALTER TABLE bills ADD COLUMN directDebit INTEGER NOT NULL DEFAULT 0 CHECK(directDebit IN (0,1))');
}
const shiftColumns = db.prepare('PRAGMA table_info(shifts)').all().map(c=>c.name);
const billColumns = db.prepare('PRAGMA table_info(bills)').all().map(c=>c.name);
if(!billColumns.includes('variable')) db.exec('ALTER TABLE bills ADD COLUMN variable INTEGER NOT NULL DEFAULT 0');
if(!billColumns.includes('category')) db.exec("ALTER TABLE bills ADD COLUMN category TEXT NOT NULL DEFAULT 'Other'");
if(!db.prepare('PRAGMA table_info(expenses)').all().some(c=>c.name==='createdMs')) db.exec('ALTER TABLE expenses ADD COLUMN createdMs INTEGER');
if(!shiftColumns.includes('ratePercent')) db.exec('ALTER TABLE shifts ADD COLUMN ratePercent INTEGER');
if(!shiftColumns.includes('premiumAfter')) db.exec('ALTER TABLE shifts ADD COLUMN premiumAfter INTEGER');
if(!db.prepare('PRAGMA table_info(expenses)').all().some(c=>c.name==='category')) db.exec("ALTER TABLE expenses ADD COLUMN category TEXT NOT NULL DEFAULT 'Other'");
if(!shiftColumns.includes('kind')) db.exec("ALTER TABLE shifts ADD COLUMN kind TEXT DEFAULT 'work'");
if(!shiftColumns.includes('leaveCents')) db.exec("ALTER TABLE shifts ADD COLUMN leaveCents INTEGER");
if(!shiftColumns.includes('autoBreak')) db.exec("ALTER TABLE shifts ADD COLUMN autoBreak INTEGER DEFAULT 0");
// Existing leave, including a manual £0 day, keeps the original amount.
if(!shiftColumns.includes('autoHoliday')) db.exec("ALTER TABLE shifts ADD COLUMN autoHoliday INTEGER NOT NULL DEFAULT 0 CHECK(autoHoliday IN (0,1))");
const fields = db.prepare('PRAGMA table_info(reminders)').all().map(c=>c.name);
if(!fields.includes('commute')) db.exec('ALTER TABLE reminders ADD COLUMN commute INTEGER');
if(!fields.includes('occurrence')) db.exec('ALTER TABLE reminders ADD COLUMN occurrence TEXT');
if(!fields.includes('shiftId')) db.exec('ALTER TABLE reminders ADD COLUMN shiftId TEXT');
if(!fields.includes('leadMinutes')) db.exec('ALTER TABLE reminders ADD COLUMN leadMinutes INTEGER');
if(!fields.includes('note')) db.exec("ALTER TABLE reminders ADD COLUMN note TEXT NOT NULL DEFAULT ''");
db.prepare('INSERT OR IGNORE INTO profile VALUES (1, ?, 0)').run(JSON.stringify(defaults));
initBillAlerts(db);
initPlannerAlerts(db);
// Only the digest is stored. Replacing the link immediately revokes the old link.
db.exec('CREATE TABLE IF NOT EXISTS calendarFeed (id INTEGER PRIMARY KEY, digest BLOB NOT NULL)');
const backups=snapshots(db,dir,collections);
let nextTest=0, lastExtended, lastBackupAttempt=0, backupWarning=false;
const tables = {};
for (const name of collections) {
  const columns = db.prepare('PRAGMA table_info(' + name + ')').all().map(c=>c.name);
  tables[name] = {
    list:db.prepare('SELECT * FROM ' + name),
    del:db.prepare('DELETE FROM ' + name + ' WHERE id=?'),
    put:db.prepare('INSERT OR REPLACE INTO ' + name + ' VALUES (' + columns.map(()=>'?').join(',') + ')'),
    columns
  };
}
function loadRecords() {
  const {value, revision} = db.prepare('SELECT * FROM profile WHERE id=1').get();
  const state = {settings:{...defaults, ...JSON.parse(value)}, revision, push:smsConfigured()};
  for (const name of collections) state[name] = tables[name].list.all();
  for (const e of state.expenses) if(e.createdMs==null) delete e.createdMs;
  for (const s of state.shifts) {
    if (s.ratePercent==null) delete s.ratePercent;
    if (s.premiumAfter==null) delete s.premiumAfter;
  }
  for (const r of state.reminders) {
    if (r.occurrence==null) delete r.occurrence;
    if (r.commute==null) delete r.commute;
  }
  return state;
}
function readState() {
  // A shift may have finished or a new week started since the last edit.
  return repriceHolidays(loadRecords());
}

function write(command, extendOnly=false) {
  db.exec('BEGIN IMMEDIATE');
  try {
    // changeState prices the final rota once, including every day of a batch.
    const before = loadRecords();
    if(!extendOnly && command.revision !== before.revision) throw new HttpError(409,'Your planner changed on another device. Refresh and try again.');
    const after = extendOnly ? extendReminders(before,randomUUID) : changeState(before, command, randomUUID);
    if (extendOnly && after===before) { db.exec('COMMIT'); return; }
    if ((command.type === 'bill' && command.action === 'edit') || (command.type==='expense' && command.action==='editBill')) {
      // A split gives earlier occurrences their own schedule ID. Carry over
      // delivery history so a change during the alert window can't resend.
      const known = new Set(before.bills.map(b => b.id));
      const past = after.bills.find(b => !known.has(b.id));
      if (past) db.prepare('UPDATE billAlerts SET billId=? WHERE billId=? AND date<?').run(past.id,command.id,command.date);
    }
    for (const key of collections) {
      if (before[key] === after[key]) continue;
      const {del, put, columns} = tables[key];
      const previous = new Map(before[key].map(row=>[row.id,row]));
      for (const row of after[key]) {
        const old = previous.get(row.id);
        previous.delete(row.id);
        // Derived fields such as holidaySource never trigger a database write.
        if (old === row || (old && columns.every(c=>row[c] === old[c]))) continue;
        put.run(...columns.map(c=>row[c] ?? null));
      }
      for (const id of previous.keys()) del.run(id);
    }
    db.prepare('UPDATE profile SET value=?, revision=revision+1 WHERE id=1').run(JSON.stringify(after.settings));
    db.exec('COMMIT');
    return {...after,revision:before.revision+1};
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status=status; }
}
const sessions = new Map();
const attempts = new Map();
const hash = input => createHash('sha256').update(input).digest();
const staticFiles = new Map();
for (const name of ['index.html','app.mjs','model.mjs','holiday.mjs','bills.mjs','tax.mjs','pay.mjs','style.css','dark.css','hills.svg','mark.svg',
  'repeats.mjs','focus.mjs','focus-ui.mjs','focus.css','budget.mjs','finance-ui.mjs','finance.css','rota.mjs','rota.css',
  'calendar-ui.mjs','planner.mjs','calendar.css','device.mjs','offline.mjs','offline.css','sw.mjs','offline.html',
  'life.mjs','life-ui.mjs','life.css','extras.mjs','extras-ui.mjs','extras.css',
  'tools.mjs','tools.css','expense.mjs','expense-ui.mjs','expense.css','limits-ui.mjs','planner.webmanifest','apple-touch-icon.png']) {
  const type = ({html:'text/html',css:'text/css',mjs:'text/javascript',svg:'image/svg+xml',webmanifest:'application/manifest+json',png:'image/png'})[name.split('.').pop()];
  staticFiles.set(name==='index.html'?'/':'/'+name, {body:readFileSync(new URL('./public/'+name, import.meta.url)),type});
}
async function body(req) {
  if (req.headers['x-adhdone'] !== '1' || req.headers['content-type']?.split(';')[0] !== 'application/json' ||
      (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']))) {
    throw new HttpError(403,'Use the planner to make changes.');
  }
  let raw='';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw+=chunk;
    if(raw.length>8192) throw new HttpError(413,'Request is too large.');
  }
  try {
    const data = JSON.parse(raw);
    if (data && typeof data==='object' && !Array.isArray(data)) return data;
  } catch {}
  throw new HttpError(400,'Invalid request.');
}
const app = createServer(async (req,res)=>{
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  const send = (status, data, mime='application/json')=>{
    res.writeHead(status,{'Content-Type': mime+'; charset=utf-8'});
    res.end(mime==='application/json'?JSON.stringify(data):data);
  };
  try {
    const path=req.url.split('?')[0];
    const isGet=req.method==='GET';
    if(isGet && path==='/health') return send(200,{ok:true});
    if(isGet && staticFiles.has(path)){
      const {body:contents,type}=staticFiles.get(path);
      return send(200,contents,type);
    }
    if(isGet&&/^\/calendar\/[a-f0-9]{64}\.ics$/.test(path)){
      const feed=db.prepare('SELECT digest FROM calendarFeed WHERE id=1').get();
      if(!feed||!timingSafeEqual(hash(path.slice(10,-4)),feed.digest))throw new HttpError(404,'Calendar unavailable.');
      return send(200,calendarIcs(loadRecords(),Date.now(),true),'text/calendar');
    }
    const token = req.headers.cookie?.match(/(?:^|;\s*)adhdone=([0-9a-f]{64})(?:;|$)/)?.[1];
    if(req.method==='POST' && path==='/api/login'){
      const input=await body(req);
      const ip=req.socket.remoteAddress;
      const now=Date.now();
      const box=attempts.get(ip) || {count:0,expires:now+300000};
      if(box.count>=10 && box.expires>now) throw new HttpError(429,'Too many attempts. Try again in five minutes.');
      if(typeof input.password!=='string' || !timingSafeEqual(hash(input.password),hash(password))){
        attempts.set(ip,box.expires<=now?{count:1,expires:now+300000}:{...box,count:box.count+1});
        throw new HttpError(401,'Check your planner password.');
      }
      attempts.delete(ip);
      const sid=randomBytes(32).toString('hex');
      const seconds=7*86400;
      sessions.delete(token);
      if(sessions.size>=100) sessions.delete(sessions.keys().next().value);
      sessions.set(sid,now+seconds*1000);
      res.setHeader('Set-Cookie','adhdone='+sid+'; Max-Age='+seconds+'; '+cookieFlags);
      return send(200,readState());
    }
    if(!(sessions.get(token)>Date.now())) throw new HttpError(401,'Sign in to your planner.');
    if(req.method==='POST'&&path==='/api/feed'){
      const input=await body(req);
      if(!(sessions.get(token)>Date.now()))throw new HttpError(401,'Sign in again.');
      if(input.action==='revoke'){
        db.prepare('DELETE FROM calendarFeed').run();
        return send(200,{enabled:false});
      }
      if(input.action==='create'){
        const secret=randomBytes(32).toString('hex');
        db.prepare('INSERT OR REPLACE INTO calendarFeed VALUES (1,?)').run(hash(secret));
        return send(200,{enabled:true,path:'/calendar/'+secret+'.ics'});
      }
      return send(200,{enabled:!!db.prepare('SELECT id FROM calendarFeed WHERE id=1').get()});
    }
    if(isGet && path==='/api/state') return send(200,readState());
    if(isGet && path==='/api/backups') return send(200,{items:backups.list(),warning:backupWarning});
    if(isGet && path.startsWith('/api/backups/')){
      const name=path.slice('/api/backups/'.length);
      const file=backups.pathFor(name);
      res.setHeader('Content-Disposition','attachment; filename="ADHDone-'+name+'"');
      return send(200,readFileSync(file),'application/octet-stream');
    }
    if(req.method==='POST' && ['/api/backup','/api/restore','/api/test-alert'].includes(path)) {
      const input=await body(req);
      if(!(sessions.get(token)>Date.now())) throw new HttpError(401,'Sign in again.');
      if(path==='/api/test-alert'){
        if(Date.now()<nextTest) throw new HttpError(429,'Wait 30 seconds before sending another test.');
        nextTest=Date.now()+30000;
        return send(200,await testNotification());
      }
      if(path==='/api/backup') return send(200,{name:backups.save('saved')});
      if(input.confirm!==true || !Number.isSafeInteger(input.revision)) throw new HttpError(400,'Confirm the backup to restore.');
      if(input.revision!==db.prepare('SELECT revision FROM profile WHERE id=1').get().revision) throw new HttpError(409,'Planner changed. Refresh before restoring.');
      backups.restore(input.name,input.revision);
      lastExtended=null;
      maintain();
      return send(200,readState());
    }
    if(isGet && ['/api/calendar.ics','/api/shifts.csv'].includes(path)) {
      const calendar=path.endsWith('ics');
      res.setHeader('Content-Disposition','attachment; filename="ADHDone-'+path.slice(5)+'"');
      return send(200,(calendar?calendarIcs:shiftsCsv)(readState()),calendar?'text/calendar':'text/csv');
    }
    if(req.method==='POST' && path==='/api/logout') {
      await body(req);
      sessions.delete(token);
      res.setHeader('Set-Cookie','adhdone=; Max-Age=0; '+cookieFlags);
      return send(200,{ok:true});
    }
    if(req.method==='POST' && path==='/api/change') {
      const input=await body(req);
      if(!(sessions.get(token)>Date.now())) throw new HttpError(401,'Sign in again.');
      if(['save','settings','week','payDates'].includes(input.type) && (!input.data || typeof input.data!=='object')) throw new HttpError(400,'Missing fields.');
      return send(200,write(input));
    }
    throw new HttpError(404,'Page not found.');
  } catch(e) {
    if(e instanceof RangeError || e instanceof HttpError) return send(e.status||400,{error:e.message});
    console.error('Request failed',e.name,e.code);
    return send(500,{error:'Could not access your planner. Check the server and retry.'});
  }
});
function maintain(){
  const now=Date.now();
  const settings=JSON.parse(db.prepare('SELECT value FROM profile WHERE id=1').get().value);
  const day=dateInZone(now,settings.zone);
  if(lastExtended!==day){
    if(settings.reminderPlans?.length)write({},true);
    lastExtended=day;
  }
  if(now-lastBackupAttempt>60000){
    lastBackupAttempt=now;
    try { backups.daily(settings.zone,now); backupWarning=false; }
    catch { backupWarning=true; console.error('Check the backup folder and free space.'); }
  }
}
function tick() {
  try { maintain(); } catch { console.error('Could not extend reminders.'); }
  for (const [id,exp] of sessions) if(exp<=Date.now()) sessions.delete(id);
  for (const [ip,box] of attempts) if(box.expires<=Date.now()) attempts.delete(ip);
  processSms(db).catch(()=>console.error('Could not process phone alerts.'));
  processPlannerAlerts(db).catch(()=>console.error('Could not process planner alerts.'));
  processBillAlerts(db).catch(()=>console.error('Could not process bill alerts.'));
}
const interval=setInterval(tick,15000);
app.listen(port,host,()=>{
  console.log('ADHDone. · Listening on '+host+':'+app.address().port);
  tick();
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{
  clearInterval(interval);
  app.close(()=>{db.close(); process.exit(0);});
});
