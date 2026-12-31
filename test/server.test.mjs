import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { billsBetween } from '../app/public/bills.mjs';
import { listPresets } from '../app/public/model.mjs';
import { previousKey } from '../app/upgrade.mjs';

const script = fileURLToPath(new URL('../app/server.mjs', import.meta.url));
const shift = {
  title: 'Night cover', date: '2026-07-10', start: '22:00', end: '06:00',
  rateCents: 1500, breakMinutes: 30,
};
const reminder = {
  title: 'Return keys', date: '2026-07-11', time: '09:15', category: 'Work',
};
const expense = { title: 'Train ticket', date: '2026-07-10', amount: 740 };

// Start the actual server on an ephemeral loopback port. No user credentials,
// delivery settings or working data are inherited from an existing installation.
async function planner(t, seed) {
  const directory = mkdtempSync(join(tmpdir(), 'adhdone-test-'));
  const password = randomBytes(32).toString('hex');
  let child, closed, origin;

  async function stop() {
    if (!child) return;
    child.kill();
    await closed;
  }
  t.after(async () => {
    await stop();
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(join(directory, 'adhdone.sqlite' + suffix), { force: true });
    }
    rmSync(join(directory,'backups'),{force:true,recursive:true});
    rmdirSync(directory);
  });

  async function restart(topic = '', legacy = false) {
    await stop();
    if (legacy) renameSync(join(directory,'adhdone.sqlite'),join(directory,previousKey.split('_')[0].toLowerCase()+'.sqlite'));
    // A restart can test new container settings, but the child must never
    // deliver a notification, even if a regression queues one immediately.
    const offline = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = () => process.exit(91)');
    child = spawn(process.execPath, ['--import', offline, script], {
      windowsHide: true, cwd: directory, stdio: ['ignore', 'pipe', 'pipe'],
      env: { HOST: '127.0.0.1', PORT: '0', DATA_DIR: directory, [legacy?previousKey:'ADHDONE_PASSWORD']: password, NTFY_TOPIC: topic },
    });
    closed = new Promise(resolve => child.once('close', resolve));
    let errors = '';
    child.stderr.on('data', chunk => { errors += chunk; });
    child.once('error', error => { errors += error.message; });
    const lines = createInterface({ input: child.stdout });
    const startupTimeout = setTimeout(() => child.kill('SIGKILL'), 10_000);
    try {
      for await (const line of lines) {
        const address = line.match(/^ADHDone\. · Listening on (127\.0\.0\.1:\d+)$/);
        if (address) {
          origin = 'http://' + address[1];
          return;
        }
      }
    } finally {
      clearTimeout(startupTimeout);
    }
    await closed;
    throw new Error('Could not start ADHDone. ' + errors);
  }

  async function request(path, { body, cookie, status = 200, headers = {} } = {}) {
    const post = body !== undefined;
    const res = await fetch(origin + path, {
      method: post ? 'POST' : 'GET',
      headers: {
        ...(post && { 'content-type': 'application/json', 'x-adhdone': '1' }),
        ...(cookie && { cookie }), ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const data = res.headers.get('content-type').includes('application/json')
      ? await res.json() : await res.text();
    assert.equal(JSON.stringify(data).includes(password), false, 'Planner password disclosed in ' + path);
    assert.equal(res.status, status, path + ' returned ' + res.status + ' ' + (data.error ?? ''));
    assert.equal(res.headers.get('cache-control'), 'no-store');
    return { data, headers: res.headers };
  }

  async function login() {
    const { data, headers } = await request('/api/login', { body: { password } });
    const setCookie = headers.get('set-cookie');
    assert.match(setCookie, /^adhdone=[a-f0-9]{64};/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    return { cookie: setCookie.split(';')[0], state: data };
  }

  async function change(session, command, status = 200) {
    const { data } = await request('/api/change', {
      cookie: session.cookie, body: { ...command, revision: session.state.revision }, status,
    });
    if (status !== 200) return data;
    assert.equal(data.revision, session.state.revision + 1);
    session.state = data;
    return data;
  }

  if (seed) {
    const db = new DatabaseSync(join(directory, 'adhdone.sqlite'));
    try { seed(db); } finally { db.close(); }
  }
  await restart();
  return { request, login, change, restart, database:join(directory, 'adhdone.sqlite') };
}

test('calendar subscription requires an explicit link, can be replaced or revoked and never grants planner access',async t=>{
  const {login,request,change,restart}=await planner(t);
  const session=await login();
  const manage=async action=>(await request('/api/feed',{cookie:session.cookie,body:{action}})).data;
  await request('/api/feed',{body:{action:'create'},status:401});
  assert.equal((await manage('menu')).enabled,false);
  const date=new Date().toISOString().slice(0,10);
  await change(session,{type:'planner',action:'save',data:{date,start:'10:00',end:'11:00',title:'Coffee',location:'Private cafe',repeat:'weekly'}});
  await change(session,{type:'save',collection:'reminders',data:reminder});
  const {path}=await manage('create');
  assert.match(path,/^\/calendar\/[a-f0-9]{64}\.ics$/);
  assert.equal(JSON.stringify(session.state).includes(path),false);
  assert.deepEqual(await manage('menu'),{enabled:true});
  await request('/api/state',{status:401});
  const {data}=await request(path);
  assert.match(data,/SUMMARY:Coffee/);
  assert.doesNotMatch(data,/Private cafe|Return keys/);
  const second=await manage('create');
  await request(path,{status:404});
  await restart();
  await request(second.path);
  const again=await login();
  assert.equal(again.state.settings.planner.events[0].title,'Coffee');
  await request('/api/feed',{cookie:again.cookie,body:{action:'revoke'}});
  await request(second.path,{status:404});
});

test('changing just pay dates preserves the rota, profile and dates through a restart', async t => {
  const { login, restart, change } = await planner(t);
  const session = await login();
  await change(session, { type:'settings', data:{...session.state.settings,cycle:'custom',cycleDays:35,taxCode:'S1257L'} });
  await change(session, { type:'save', collection:'shifts', data:shift });
  const before=session.state;
  await change(session, { type:'payDates', data:{cutoffDay:0,payDay:2} },400);
  await change(session, { type:'payDates', data:{cutoffDay:25,payDay:42} },400);
  await change(session, { type:'payDates', data:{cutoffDay:25,payDay:3,taxCode:'NT'} });
  assert.deepEqual(session.state.settings,{...before.settings, cycle:'payday',cutoffDay:25,payDay:3});
  assert.deepEqual(session.state.shifts,before.shifts);
  await restart();
  assert.deepEqual((await login()).state,session.state);
});

test('adding bills to an older planner preserves expenses and saves only the schedule and exceptions', async t => {
  const { login, restart, change, request } = await planner(t, db => {
    db.exec(`
      CREATE TABLE expenses (id TEXT PRIMARY KEY, title TEXT, series TEXT, date TEXT, amount INTEGER);
      INSERT INTO expenses VALUES ('old','Travel','series','2027-01-31',640);
    `);
  });
  let session = await login();
  const stale = await login();
  const { expenses } = session.state;
  assert.equal(expenses[0].amount, 640);
  assert.deepEqual(session.state.bills, []);
  assert.deepEqual(session.state.billEvents, []);
  const data = { title:'Internet', amount:3200, date:'2027-01-31', frequency:'monthly',
    until:null, monthEnd:false, phone:false };
  const add = { type:'bill', action:'add', data };
  await change(session, { ...add, data:{ ...data, date:'2027-02-30' } }, 400);
  await change(session, { ...add, data:{ ...data, phone:true } }, 400);
  await change(session, add);
  await change(stale, add, 409);
  const { id } = session.state.bills[0];
  const status = { type:'bill', action:'status', id, date:'2027-02-28', data:{ status:'paid' } };
  await change(session, { ...status, date:'2027-02-27' }, 400);
  await change(session, { ...status, action:'amount', data:{ amount:3000 } });
  await change(session, status);
  await change(session, { ...status, date:'2027-03-31', data:{ status:'skipped' } });
  await change(session, { type:'bill', action:'stop', id, date:'2027-01-31' }, 400);
  await restart();
  session = await login();
  assert.deepEqual(session.state.expenses, expenses);
  assert.equal(session.state.bills.length, 1);
  assert.equal(session.state.billEvents.length, 2);
  const dates = () => billsBetween(session.state,'2027-01-01','2027-05-31').map(b=>[b.date,b.amount,b.status]);
  const previous = [['2027-01-31',3200,'due'],['2027-02-28',3000,'paid'],['2027-03-31',3200,'skipped']];
  assert.deepEqual(dates(), [...previous,['2027-04-30',3200,'due'],['2027-05-31',3200,'due']]);
  await change(session, { type:'bill', action:'edit', id, date:'2027-04-30',
    data:{ ...data, date:'2027-04-30', amount:3400 } });
  await restart();
  session = await login();
  assert.deepEqual(dates(), [...previous,['2027-04-30',3400,'due'],['2027-05-31',3400,'due']]);
  const may = billsBetween(session.state,'2027-05-01','2027-05-31')[0];
  await change(session, { type:'bill', action:'stop', id:may.billId, date:may.date });
  await restart();
  session = await login();
  assert.deepEqual(dates(), [...previous,['2027-04-30',3400,'due']]);
  assert.deepEqual(session.state.expenses, expenses);
  assert.doesNotMatch((await request('/api/shifts.csv', { cookie:session.cookie })).data, /Internet/);
});

test('upgrading a bill schedule preserves manual history and Direct Debit exceptions across restarts', async t => {
  const { login, restart, change } = await planner(t, db => {
    db.exec(`
      CREATE TABLE bills (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, amount INTEGER NOT NULL, date TEXT NOT NULL,
        frequency TEXT NOT NULL, until TEXT, phone INTEGER NOT NULL, monthEnd INTEGER NOT NULL, anchorDay INTEGER NOT NULL
      );
      CREATE TABLE billEvents (
        id TEXT PRIMARY KEY, billId TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL, amount INTEGER,
        UNIQUE (billId, date)
      );
      INSERT INTO bills VALUES ('old','Internet',3500,'2024-01-31','monthly',NULL,0,0,31);
      INSERT INTO billEvents VALUES ('receipt','old','2024-01-31','paid',3100);
    `);
  });
  let session = await login();
  const timeline = () => billsBetween(session.state, '2024-01-01', '2024-04-30', Date.parse('2024-04-30T12:00Z'))
    .map(b => [b.date,b.amount,b.status]);
  const history = [['2024-01-31',3100,'paid'],['2024-02-29',3500,'due']];
  assert.equal(session.state.bills[0].directDebit, 0);
  assert.deepEqual(timeline().slice(0,2), history);
  const data = { title:'Internet', date:'2024-03-31', frequency:'monthly', amount:3700, directDebit:true };
  await change(session, {type:'bill', action:'edit', id:'old', date:data.date, data});
  const correction = {type:'bill', action:'status', id:'old', date:data.date};
  await change(session, {...correction, data:{status:'due'}});
  await restart();
  session = await login();
  assert.equal(session.state.bills.find(b => b.id === 'old').directDebit, 1);
  assert.deepEqual(timeline(), [...history,['2024-03-31',3700,'due'],['2024-04-30',3700,'paid']]);
  await change(session, {...correction, data:{status:'auto'}});
  await change(session, {type:'bill', action:'add', data:{...data, title:'Gas', date:'2025-01-01'}});
  await restart();
  session = await login();
  assert.equal(session.state.bills.find(b => b.title === 'Gas').directDebit, 1);
  assert.deepEqual(timeline(), [...history,['2024-03-31',3700,'paid'],['2024-04-30',3700,'paid']]);
  assert.equal(session.state.billEvents.length, 1);
  assert.equal(session.state.billEvents[0].id, 'receipt');
});

test('a schedule split keeps earlier bill alerts with their dates without leaking the delivery ledger', async t => {
  const { login, change, database, restart } = await planner(t);
  const session = await login();
  const data = { title:'Phone', amount:900, date:'2027-01-01', frequency:'monthly',
    until:null, monthEnd:false, phone:false };
  await change(session, { type:'bill', action:'add', data });
  const { id } = session.state.bills[0];
  const db = new DatabaseSync(database);
  try {
    // Simulate alerts already claimed by the worker. No delivery service is used.
    db.prepare("INSERT INTO billAlerts (billId,date,status) VALUES (?,'2027-01-01','sent'),(?,'2027-02-01','sent')").run(id,id);
    await change(session, { type:'bill', action:'edit', id, date:'2027-02-01',
      data:{ ...data, date:'2027-02-01', amount:1000 } });
    await restart();
    const { state } = await login();
    assert.equal('billAlerts' in state,false);
    const due = billsBetween(state,'2027-01-01','2027-02-01');
    assert.equal(due.length,2);
    assert.notEqual(due[0].billId,id);
    assert.equal(due[1].billId,id);
    const markers = db.prepare('SELECT billId,date,status FROM billAlerts ORDER BY date').all();
    assert.deepEqual(markers.map(row=>[row.billId,row.date,row.status]),due.map(b=>[b.billId,b.date,'sent']));
  } finally { db.close(); }
});

test('reloading the topic enables phone reminders without disclosing it to any client', async t => {
  const { login, restart, change, request } = await planner(t);
  const topic = 'TestTopic1234567'.repeat(2);
  const save = { type: 'save', collection: 'reminders',
    data: { ...reminder, date: '2099-07-11', sms: true, note: 'Private test note' } };
  await restart(topic.slice(1));
  const disabled = await login();
  assert.equal(disabled.state.push, false);
  assert.equal(JSON.stringify(disabled.state).includes(topic.slice(1)), false);
  await change(disabled, save, 400);
  await restart(topic);
  const session = await login();
  assert.equal(session.state.push, true);
  assert.equal(JSON.stringify(session.state).includes(topic), false);
  await change(session, save);
  assert.equal(session.state.reminders[0].smsStatus, 'pending');
  assert.equal(JSON.stringify(session.state).includes(topic), false);
  for (const path of ['/api/state', '/api/calendar.ics', '/api/shifts.csv', '/app.mjs', '/health']) {
    const { data } = await request(path, { cookie: session.cookie });
    assert.equal(JSON.stringify(data).includes(topic), false, 'Topic disclosed in ' + path);
  }
  await restart();
  const restored = await login();
  assert.equal(restored.state.push, false);
  assert.deepEqual(restored.state.reminders, session.state.reminders);
});

test('upgrading older shifts preserves manual unpaid breaks and previous settings', async t => {
  const { login, change, restart } = await planner(t, db => {
    db.exec(`
      CREATE TABLE profile (id INTEGER PRIMARY KEY, value TEXT NOT NULL, revision INTEGER NOT NULL);
      INSERT INTO profile VALUES (1, '{"name":"Sam","breakMinutes":45,"configured":true}', 8);
      CREATE TABLE shifts (id TEXT PRIMARY KEY, title TEXT, series TEXT, date TEXT,
        start TEXT, end TEXT, rateCents INTEGER, breakMinutes INTEGER);
      INSERT INTO shifts VALUES ('old', 'Shop', '', '2026-07-06', '09:00', '17:00', 1400, 20);
    `);
  });
  const session = await login();
  const { shifts, revision, settings } = session.state;
  assert.equal(revision, 8);
  assert.equal(settings.name, 'Sam');
  assert.equal(settings.breakMinutes, 45);
  assert.equal(settings.monthStart, 1);
  assert.deepEqual(shifts, [{
    id: 'old', title: 'Shop', series: '', date: '2026-07-06', start: '09:00', end: '17:00',
    rateCents: 1400, breakMinutes: 20, kind: 'work', leaveCents: null, autoBreak: 0, autoHoliday: 0,
  }]);
  await change(session, { type: 'week', data: {
    start: '2026-07-06', entries: [{ ...shifts[0], end: '18:00' }],
  } });
  await restart();
  const restored = await login();
  assert.deepEqual(restored.state.shifts, [{ ...shifts[0], end: '18:00' }]);
  assert.equal(restored.state.revision, 9);
});

test('legacy holidays stay manual while automatic holidays follow corrected history across restarts and exports', async t => {
  const {login, change, request, restart} = await planner(t, db => {
    db.exec(`
      CREATE TABLE shifts (id TEXT PRIMARY KEY, title TEXT, series TEXT, date TEXT,
        start TEXT, end TEXT, rateCents INTEGER, breakMinutes INTEGER, kind TEXT, leaveCents INTEGER, autoBreak INTEGER);
      INSERT INTO shifts VALUES ('old', 'Booked', '', '2024-07-10', NULL, NULL, 0, 0, 'holiday', 8800, 0);
    `);
  });
  let session = await login();
  const row = date => session.state.shifts.find(s => s.date === date);
  const checkHolidays = (amount, source) => {
    assert.equal(row('2024-07-10').autoHoliday, 0);
    assert.equal(row('2024-07-10').leaveCents, 8800);
    assert.equal(row('2024-07-10').holidaySource, undefined);
    for (const date of ['2024-07-08', '2024-07-09']) {
      const {autoHoliday, leaveCents, holidaySource} = row(date);
      assert.deepEqual([autoHoliday, leaveCents, holidaySource], [1, amount, source]);
    }
  };
  const save = {type:'save', collection:'shifts'};
  const holiday = {date:'2024-07-08', kind:'holiday', title:'Annual leave', copies:2, every:1};
  assert.equal(session.state.settings.autoHoliday, true);
  await change(session, {...save, data:{...holiday, autoHoliday:'false'}}, 400);
  await change(session, {...save, data:{...holiday, autoHoliday:true, leaveCents:99999}});
  checkHolidays(0, 'pending');
  await change(session, {type:'preset', data:{key:'holiday', autoHoliday:true, leaveCents:5000}});
  checkHolidays(5000, 'fallback');
  const worked = {...shift, date:'2024-07-01'};
  await change(session, {...save, data:worked});
  checkHolidays(11250, 'average');
  const id = row(worked.date).id;
  await change(session, {...save, id, data:{...worked, breakMinutes:60}});
  checkHolidays(10500, 'average');
  await restart();
  session = await login();
  checkHolidays(10500, 'average');
  const {data} = await request('/api/shifts.csv', {cookie:session.cookie});
  assert.equal(data.match(/,"GBP",,105\.00,Holiday/g)?.length, 2);
  assert.ok(data.includes(',"GBP",,88.00,Holiday'));
  await change(session, {type:'delete', collection:'shifts', id});
  checkHolidays(5000, 'fallback');
  await change(session, {type:'settings', data:{...session.state.settings, holidayCents:null}});
  checkHolidays(0, 'pending');
});

test('reading a saved estimate refreshes stale amounts for the planner and CSV without an edit', async t => {
  const {login, request} = await planner(t, db => {
    db.exec(`
      CREATE TABLE shifts (id TEXT PRIMARY KEY, title TEXT, series TEXT, date TEXT,
        start TEXT, end TEXT, rateCents INTEGER, breakMinutes INTEGER, kind TEXT,
        leaveCents INTEGER, autoBreak INTEGER, autoHoliday INTEGER);
      INSERT INTO shifts VALUES ('work', 'Cover', '', '2024-07-01', '09:00', '14:00', 1200, 30, 'work', NULL, 1, 0);
      INSERT INTO shifts VALUES ('leave', 'Leave', '', '2024-07-08', NULL, NULL, 0, 0, 'holiday', 0, 0, 1);
    `);
  });
  const {state, cookie} = await login();
  assert.equal(state.revision, 0);
  assert.equal(state.shifts.find(row => row.id === 'leave').leaveCents, 5400);
  assert.deepEqual((await request('/api/state', {cookie})).data, state);
  assert.ok((await request('/api/shifts.csv', {cookie})).data.includes(',"GBP",,54.00,Holiday'));
});

test('older reminders gain private notes that survive a restart and stay out of exports', async t => {
  const { login, change, request, restart } = await planner(t, db => {
    db.exec(`
      CREATE TABLE reminders (id TEXT PRIMARY KEY, title TEXT, series TEXT, dueMs INTEGER,
        category TEXT, done INTEGER, sms INTEGER, smsStatus TEXT);
      INSERT INTO reminders VALUES ('old', 'Return keys', '', 1783761300000, 'Work', 0, 0, 'off');
    `);
  });
  const session = await login();
  assert.equal(session.state.reminders[0].note, '');
  await change(session, { type: 'save', collection: 'reminders', id: 'old',
    data: { ...reminder, note: 'Private details' } });
  await restart();
  const { state, cookie } = await login();
  assert.equal(state.reminders[0].note, 'Private details');
  const { data } = await request('/api/calendar.ics', { cookie });
  assert.match(data, /Return keys/);
  assert.doesNotMatch(data, /Private details/);
});

test('undoing the latest snooze works across restarts and consumes the saved undo', async t => {
  const { login, change, restart } = await planner(t);
  const session = await login();
  await change(session, { type:'save', collection:'reminders', data:{ ...reminder, date:'2099-01-01' } });
  const [original] = session.state.reminders;
  const command = { collection:'reminders', id:original.id };
  await change(session, { ...command, type:'snooze' });
  await restart();
  const reopened = await login();
  assert.equal(reopened.state.settings.lastSnooze.id, original.id);
  assert.equal(reopened.state.reminders[0].dueMs, original.dueMs + 600000);
  await change(reopened, { ...command, type:'unsnooze' });
  await restart();
  const restored = await login();
  assert.deepEqual(restored.state.reminders, [original]);
  assert.equal(restored.state.settings.lastSnooze, undefined);
  await change(restored, { ...command, type:'unsnooze' }, 400);
});

test('week saves commit work, holiday and sick pay together and roll back invalid changes', async t => {
  const { login, change, request, restart } = await planner(t);
  const session = await login();
  const start = '2026-07-06';
  const entries = [
    { ...shift, date: start, kind: 'work', autoBreak: true, breakMinutes: 0 },
    { title: 'Holiday', date: '2026-07-08', kind: 'holiday', leaveCents: 10800 },
    { title: 'Sick day', date: '2026-07-09', kind: 'ssp', leaveCents: 2465 },
  ];
  await change(session, { type: 'week', data: { start, entries } });
  const { shifts } = session.state;
  assert.deepEqual(shifts.map(s => [s.kind, s.autoBreak, s.breakMinutes, s.leaveCents]), [
    ['work', 1, 30, null], ['holiday', 0, 0, 10800], ['ssp', 0, 0, 2465],
  ]);
  await change(session, { type: 'week', data: { start, entries: [
    { ...shifts[0], remove: true }, { ...shifts[1], leaveCents: -1 },
  ] } }, 400);
  assert.deepEqual((await request('/api/state', { cookie: session.cookie })).data, session.state);
  await restart();
  assert.deepEqual((await login()).state, session.state);
});

test('planner data and downloads require an active session and logout revokes it', async t => {
  const { request, login } = await planner(t);
  assert.deepEqual((await request('/health')).data, { ok: true });
  assert.match((await request('/')).headers.get('content-type'), /^text\/html/);
  await request('/api/login', { body: { password: 'incorrect' }, status: 401 });
  await request('/api/change', { body: {}, status: 401 });
  for (const path of ['/api/state', '/api/calendar.ics', '/api/shifts.csv']) {
    await request(path, { status: 401 });
  }
  const { cookie, state } = await login();
  assert.equal(state.revision, 0);
  assert.equal(state.push, false);
  assert.deepEqual((await request('/api/state', { cookie })).data, state);
  const logout = await request('/api/logout', { cookie, body: {} });
  assert.match(logout.headers.get('set-cookie'), /^adhdone=; Max-Age=0/);
  await request('/api/state', { cookie, status: 401 });
  await request('/api/shifts.csv', { cookie, status: 401 });
});

test('the dark app shell and artwork are available on a new server', async t => {
  const {request} = await planner(t);
  const html = (await request('/')).data;
  assert.match(html,/data-theme="dark"/);
  assert.ok(html.includes('<title>ADHDone.</title>'));
  for(const path of ['style.css','dark.css','mark.svg','hills.svg','app.mjs','pay.mjs','tax.mjs','model.mjs','holiday.mjs','bills.mjs']){
    const {data,headers} = await request('/'+path);
    assert.ok(data.length>50);
    assert.match(headers.get('content-type'),/^(text\/(css|javascript)|image\/svg\+xml)/);
  }
});

test('rota patterns, day rates and days off persist without changing saved shifts', async t => {
  const {login,change,restart} = await planner(t);
  const session = await login();
  const night = {start:'21:30',end:'05:30',rateCents:1850};
  const preset = data=>({type:'preset',data});
  await change(session,{type:'save',collection:'shifts',data:shift});
  await change(session,preset({key:'night',...night}));
  await change(session,preset({key:'holiday',leaveCents:12500}));
  await change(session,preset({key:'ssp',leaveCents:2465}));
  await change(session,{type:'week',data:{start:'2026-07-06',entries:[{date:'2026-07-08',off:true}]}});
  await change(session,{type:'settings',data:{...session.state.settings,rateCents:1600,presets:{}}});
  for(const data of [{key:'unknown'}, {key:'night',...night,end:night.start},
    {key:'early',...night,rateCents:-1},{key:'ssp',leaveCents:-1}]){
    await change(session,preset(data),400);
  }
  await restart();
  const {state} = await login();
  assert.deepEqual(state.settings.presets.night,night);
  assert.equal(state.settings.holidayCents,12500);
  assert.equal(state.settings.autoHoliday,false);
  assert.equal(state.settings.sspCents,2465);
  assert.deepEqual(state.settings.offDates,['2026-07-08']);
  assert.equal(state.shifts[0].rateCents,shift.rateCents);
});

test('custom and hidden rota buttons survive settings changes, restarts and stale requests', async t => {
  const {login, change, restart} = await planner(t);
  let session = await login();
  const stale = await login();
  const preset = data => ({ type:'preset', data });
  const buttons = () => listPresets(session.state.settings);
  const custom = { action:'add', name:'Saturday', colour:'early', start:'10:00', end:'16:00', rateCents:null };
  await change(session, preset(custom));
  const {key} = buttons().find(p => !p.builtin);
  await change(session, preset({ action:'edit', key, name:'Saturday cover' }));
  await change(session, preset({ action:'edit', key:'early', name:'Opening' }));
  await change(session, preset({ action:'remove', key:'early' }));
  await change(stale, preset({ action:'remove', key }), 409);
  await change(session, preset({ ...custom, name:'opening' }), 400);
  const expected = buttons();
  await change(session, { type:'settings', data:{ ...session.state.settings, rateCents:1650, presets:{} } });
  await restart();
  session = await login();
  assert.deepEqual(buttons(), expected);
  assert.equal(buttons().find(p => p.key === key).name, 'Saturday cover');
  assert.equal(buttons().find(p => p.key === 'early').hidden, true);
  await change(session, preset({ action:'restore', key:'early' }));
  await change(session, preset({ action:'remove', key }));
  await restart();
  session = await login();
  assert.equal(buttons().some(p => p.key === key), false);
  const early = buttons().find(p => p.key === 'early');
  assert.equal(early.name, 'Opening');
  assert.equal(early.hidden, false);
});

test('invalid requests and stale edits leave saved changes intact', async t => {
  const { request, login, change } = await planner(t);
  const first = await login();
  const second = await login();
  const { cookie } = first;
  const save = { type: 'save', collection: 'shifts', data: shift };
  for (const headers of [{ 'x-adhdone': '' }, { 'content-type': 'text/plain' }, { 'sec-fetch-site': 'cross-site' }]) {
    await request('/api/change', { cookie, headers, body: { ...save, revision: 0 }, status: 403 });
  }
  await request('/api/change', { cookie, body: '{', status: 400 });
  await request('/api/change', { cookie, body: { title: 'x'.repeat(8193) }, status: 413 });
  await change(first, { ...save, data: { ...shift, breakMinutes: 480 } }, 400);
  await change(first, { type: 'settings', data: { ...first.state.settings, taxCode: '?' } }, 400);
  await change(first, { type: 'save', collection: 'reminders', data: { ...reminder, sms: true } }, 400);
  await change(first, save);
  await change(first, save, 400);
  await change(second, { type: 'save', collection: 'expenses', data: expense }, 409);
  second.state = (await request('/api/state', { cookie: second.cookie })).data;
  assert.deepEqual(second.state, first.state);
  await change(second, { type: 'save', collection: 'expenses', data: expense });
  assert.equal(second.state.expenses.length, 1);
  assert.deepEqual(second.state.shifts, first.state.shifts);
});

test('settings, shifts, reminders and expenses survive restarts and export correctly', async t => {
  const { request, login, change, restart } = await planner(t);
  const session = await login();
  await change(session, { type: 'settings', data: {
    ...session.state.settings, name: 'Sam', taxCode: 's1257l', rateCents: 1500,
    zone: 'Europe/London', cycle: 'fortnightly', breakMinutes: 30,
  } });
  assert.equal(session.state.settings.taxCode, 'S1257L');
  assert.equal(session.state.settings.configured, true);
  await change(session, { type: 'save', collection: 'shifts', data: shift });
  const id = session.state.shifts[0].id;
  await change(session, { type: 'save', collection: 'shifts', id, data: { ...shift, end: '07:00' } });
  assert.equal(session.state.shifts.length, 1);
  assert.equal(session.state.shifts[0].id, id);
  await change(session, { type: 'save', collection: 'reminders', data: reminder });
  await change(session, { type: 'save', collection: 'expenses', data: expense });

  await restart();
  await request('/api/state', { cookie: session.cookie, status: 401 });
  const restored = await login();
  assert.deepEqual(restored.state, session.state);
  const { cookie } = restored;
  const ics = await request('/api/calendar.ics', { cookie });
  assert.match(ics.headers.get('content-type'), /^text\/calendar/);
  assert.equal(ics.headers.get('content-disposition'), 'attachment; filename="ADHDone-calendar.ics"');
  assert.ok(ics.data.includes('DTSTART:20260710T210000Z\r\nDTEND:20260711T060000Z\r\nSUMMARY:Night cover'));
  assert.ok(ics.data.includes('SUMMARY:Return keys'));
  assert.doesNotMatch(ics.data, /Train ticket|S1257L/);
  const csv = await request('/api/shifts.csv', { cookie });
  assert.match(csv.headers.get('content-type'), /^text\/csv/);
  assert.equal(csv.headers.get('content-disposition'), 'attachment; filename="ADHDone-shifts.csv"');
  assert.ok(csv.data.includes('"Night cover",2026-07-10,22:00,2026-07-11,07:00'));
  assert.ok(csv.data.includes('540,30,510,8.5000,"GBP",15.00,127.50'));
  assert.doesNotMatch(csv.data, /Return keys|Train ticket|S1257L/);

  await change(restored, { type: 'toggle', collection: 'reminders', id: restored.state.reminders[0].id });
  await change(restored, { type: 'delete', collection: 'expenses', id: restored.state.expenses[0].id });
  assert.doesNotMatch((await request('/api/calendar.ics', { cookie })).data, /Return keys/);
  await restart();
  const { state } = await login();
  assert.deepEqual(state, restored.state);
  assert.equal(state.reminders[0].done, 1);
  assert.deepEqual(state.expenses, []);
});

test('daily and manual backups are private, restore all planner sections and keep a rollback copy',async t=>{
  const {request,login,change,restart}=await planner(t);
  await request('/api/backups',{status:401});
  await request('/api/backup',{status:401,body:{}});
  await request('/api/restore',{status:401,body:{}});
  await request('/api/test-alert',{status:401,body:{}});
  const session=await login();
  const {cookie}=session;
  await request('/api/test-alert',{cookie,body:{},status:400});
  await request('/api/backup',{cookie,body:{},headers:{'sec-fetch-site':'cross-site'},status:403});
  const list=async()=> (await request('/api/backups',{cookie})).data.items;
  assert.equal((await list()).filter(b=>b.kind==='daily').length,1);
  await change(session,{type:'focus',action:'task',data:{title:'Buy tea',selected:true}});
  await change(session,{type:'finance',action:'pot',data:{title:'Car',goalCents:100000,openingCents:20000}});
  await change(session,{type:'save',collection:'expenses',data:{...expense,category:'Transport'}});
  await change(session,{type:'save',collection:'reminders',data:{...reminder,date:new Date().toISOString().slice(0,10),every:7,forever:true}});
  await change(session,{type:'save',collection:'shifts',data:{...shift,ratePercent:150,premiumAfter:240}});
  await change(session,{type:'bill',action:'add',data:{title:'Rent',date:'2027-01-01',amount:50000,frequency:'monthly',directDebit:true,phone:false,until:null,monthEnd:false}});
  await change(session,{type:'settings',data:{...session.state.settings,rateCents:1500}});
  const {name}=(await request('/api/backup',{cookie,body:{}})).data;
  await request('/api/backups/'+name,{status:401});
  await request('/api/backups/adhdone.sqlite',{cookie,status:400});
  const download=await request('/api/backups/'+name,{cookie});
  assert.match(download.data,/^SQLite format 3/);
  const saved=session.state.revision;
  await change(session,{type:'delete',collection:'expenses',id:session.state.expenses[0].id});
  const revision=session.state.revision;
  const restore=(body,status=200)=>request('/api/restore',{cookie,body,status});
  await restore({name,revision},400);
  await restore({name,revision:saved,confirm:true},409);
  await restore({name:'../adhdone.sqlite',revision,confirm:true},400);
  const {data}=await restore({name,revision,confirm:true});
  assert.equal(data.revision,revision+1);
  assert.equal(data.settings.focus.tasks[0].title,'Buy tea');
  assert.equal(data.settings.finance.pots[0].title,'Car');
  assert.equal(data.settings.reminderPlans.length,1);
  assert.equal(data.reminders.length,7);
  assert.equal(data.shifts[0].ratePercent,150);
  assert.equal(data.shifts[0].premiumAfter,240);
  assert.equal(data.bills[0].directDebit,1);
  assert.equal(data.expenses[0].category,'Transport');
  const undo=(await list()).find(b=>b.kind==='undo');
  assert.ok(undo);
  await restore({name:undo.name,revision:data.revision,confirm:true});
  for(let i=0;i<6;i++)await request('/api/backup',{cookie,body:{}});
  assert.equal((await list()).filter(b=>b.kind==='saved').length,5);
  await restart();
  const restored=await login();
  assert.equal(restored.state.expenses.length,0);
  assert.equal(restored.state.reminders.length,7);
  assert.equal((await request('/api/backups',{cookie:restored.cookie})).data.items.filter(b=>b.kind==='daily').length,1);
});

test('standalone phone shell links only bundled assets',async t=>{
  const {request}=await planner(t);
  const html=(await request('/')).data;
  assert.match(html,/apple-touch-icon/);
  const manifest=JSON.parse((await request('/planner.webmanifest')).data);
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.start_url,'./');
  assert.match((await request('/apple-touch-icon.png')).headers.get('content-type'),/^image\/png/);
  for(const path of ['budget.mjs','finance-ui.mjs','focus.mjs','focus-ui.mjs','repeats.mjs','rota.mjs','tools.mjs','focus.css','finance.css','rota.css','tools.css','expense.mjs','expense-ui.mjs','expense.css','limits-ui.mjs'])await request('/'+path);
});

test('upgrading the previous volume and password keeps an existing budget, including after a second restart',async t=>{
  const {login,change,restart,database}=await planner(t);
  const session=await login();
  await change(session,{type:'expense',action:'save',data:{...expense,category:'Transport'}});
  await change(session,{type:'focus',action:'task',data:{title:'Pick up parcel'}});
  await change(session,{type:'finance',action:'pot',data:{title:'Trip',openingCents:4200,goalCents:8000}});
  await restart('',true);
  const upgraded=await login();
  assert.ok(existsSync(database));
  assert.deepEqual(upgraded.state,session.state);
  await change(upgraded,{type:'settings',section:'profile',data:{name:'Casey',zone:'Etc/GMT'}});
  await change(upgraded,{type:'settings',section:'shifts',data:{rateCents:1500,contractMinutes:0,breakAfterMinutes:300}});
  await change(upgraded,{type:'settings',section:'pay',data:{cycle:'payday',cutoffDay:25,payDay:31}});
  await change(upgraded,{type:'settings',section:'leave',data:{leaveDays:25}});
  await restart();
  const restored=(await login()).state;
  assert.deepEqual(restored.expenses,session.state.expenses);
  assert.equal(restored.settings.focus.tasks[0].title,'Pick up parcel');
  assert.equal(restored.settings.finance.pots[0].openingCents,4200);
  for(const [k,v] of Object.entries({name:'Casey',rateCents:1500,contractMinutes:0,payDay:31,leaveDays:25})){
    assert.equal(restored.settings[k],v);
  }
});

test('conversion, undo and variable bill amounts persist atomically',async t=>{
  const {login,change,restart}=await planner(t);
  const session=await login();
  const data={title:'Energy',amount:6500,date:'2026-12-05',category:'Utilities'};
  await change(session,{type:'expense',action:'save',data});
  const original=session.state.expenses[0];
  const convert={type:'expense',action:'save',id:original.id,data:{...data,bill:true,frequency:'monthly',variable:true,directDebit:true}};
  await change(session,convert);
  assert.equal(session.state.expenses.length,0);
  const undo=session.state.settings.expenseUndo.id;
  await change(session,{type:'expense',action:'undo',id:undo});
  assert.deepEqual(session.state.expenses,[original]);
  assert.equal(session.state.bills.length,0);
  await change(session,convert);
  const bill=session.state.bills[0];
  await change(session,{type:'bill',action:'amount',id:bill.id,date:data.date,data:{amount:5234}});
  await restart();
  const {state}=await login();
  const [payment]=billsBetween(state,data.date,data.date);
  assert.equal(payment.amount,5234);
  assert.equal(payment.estimated,false);
  assert.equal(payment.status,'paid');
  assert.equal(payment.category,'Utilities');
  assert.equal(state.expenses.length,0);
  assert.equal(state.settings.expenseUndo,undefined);
});
