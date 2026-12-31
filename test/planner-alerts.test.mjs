import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { initPlannerAlerts, processPlannerAlerts, processSms } from '../app/sms.mjs';

const env = {NTFY_TOPIC:'abcDEF_-'.repeat(4)};
const now = Date.parse('2027-06-01T08:00Z'); // 09:00 in London.
const minute = 60_000;
const accepted = () => Response.json({event:'message',topic:env.NTFY_TOPIC});
const appointment = {id:'trip',title:'Private appointment',location:'Private address',date:'2027-06-01',
  start:'09:30',end:'10:00',travel:30,repeat:'weekly',notify:true};

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE profile (id INTEGER PRIMARY KEY,value TEXT);
    CREATE TABLE reminders (id TEXT PRIMARY KEY,dueMs INTEGER,done INTEGER,sms INTEGER,smsStatus TEXT);`);
  initPlannerAlerts(db);
  const requests = [];
  const send = (url,options) => {requests.push({url,...options}); return accepted();};
  function set(planner) {
    db.prepare('INSERT OR REPLACE INTO profile VALUES(1,?)').run(JSON.stringify({zone:'Europe/London',planner}));
  }
  set({});
  return {
    db, requests, set, send,
    tick:(at=now,fetchImpl=send,config=env)=>processPlannerAlerts(db,{now:at,env:config,fetchImpl}),
    add:(id,due=now,status='sent',done=0,sms=1)=>db.prepare('INSERT INTO reminders VALUES(?,?,?,?,?)')
      .run(id,due,done,sms,status),
  };
}

test('only opted-in events send at leave time or 09:00 local, once per occurrence, without disclosing details',async t=>{
  const {db,requests,set,tick}=setup(t);
  set({events:[
    appointment,{...appointment,id:'birthday',allDay:true,travel:0},
    {...appointment,id:'silent',notify:false},{...appointment,id:'skip',skip:['2027-06-01','2027-06-08']},
    {...appointment,id:'over',repeat:'once',start:'08:30',end:'08:55',travel:0}
  ]});
  await tick(now-1);
  await tick(now,undefined,{});
  assert.equal(requests.length,0);
  await tick();
  initPlannerAlerts(db);
  await tick(now+5*minute);
  assert.equal(requests.length,2);
  await tick(now+7*24*60*minute);
  assert.equal(requests.length,4);
  for (const req of requests) {
    assert.equal(req.url,'https://ntfy.sh/'+env.NTFY_TOPIC);
    assert.equal(req.method,'POST');
    assert.equal(req.body,'A reminder is due.');
    assert.equal(req.headers['X-Title'],'Reminder');
    assert.doesNotMatch(JSON.stringify(req),/address|appointment|trip|birthday|2027|09:30/);
  }
  await tick(now+14*24*60*minute+60*minute);
  assert.equal(requests.length,4);
});

test('tomorrow’s appointment can require leaving tonight',async t=>{
  const {requests,set,tick}=setup(t);
  set({events:[{...appointment,date:'2027-06-02',start:'00:15',end:'01:00',travel:30}]});
  await tick(Date.parse('2027-06-01T22:44:59Z'));
  assert.equal(requests.length,0);
  await tick(Date.parse('2027-06-01T22:45:00Z'));
  assert.equal(requests.length,1);
});

test('one follow-up per open, opted-in and successfully sent reminder even if the setting changes',async t=>{
  const {db,requests,set,tick,add}=setup(t);
  add('waiting');
  add('done',now,'sent',1);
  add('quiet',now,'sent',0,0);
  add('missed',now,'missed');
  add('pending',now,'pending');
  add('old',now-61*minute);
  await tick(now+15*minute);
  set({follow:15});
  await tick(now+15*minute-1);
  assert.equal(requests.length,0);
  await tick(now+15*minute);
  assert.equal(requests.length,1);
  set({follow:30});
  initPlannerAlerts(db);
  await tick(now+30*minute);
  assert.equal(requests.length,1);
  assert.equal(db.prepare("SELECT smsStatus FROM reminders WHERE id='waiting'").get().smsStatus,'sent');
});

test('a late first alert and a snooze both start a fresh waiting interval',async t=>{
  const {db,requests,set,tick,add,send}=setup(t);
  set({follow:15});
  add('late',now-20*minute,'pending');
  await processSms(db,{env,now,fetchImpl:send});
  initPlannerAlerts(db);
  await tick(now+15*minute-1);
  assert.equal(requests.length,1);
  await tick(now+15*minute);
  assert.equal(requests.length,2);
  const snoozed = now+30*minute;
  db.prepare("UPDATE reminders SET dueMs=?, smsStatus='pending' WHERE id='late'").run(snoozed);
  await tick(snoozed);
  assert.equal(requests.length,2);
  await processSms(db,{env,now:snoozed,fetchImpl:send});
  await tick(snoozed+15*minute-1);
  assert.equal(requests.length,3);
  await tick(snoozed+15*minute);
  await tick(snoozed+16*minute);
  assert.equal(requests.length,4);
});

test('concurrent ticks claim once and re-read edits before sending the next message',async t=>{
  const {db,requests,set,tick,add}=setup(t);
  set({follow:60,events:[appointment]});
  add('one',now-60*minute);
  add('two',now-60*minute);
  const wait=Promise.withResolvers();
  let calls=0;
  const first=tick(now,()=>{calls++;return wait.promise});
  await tick();
  assert.equal(calls,1);
  db.exec("UPDATE reminders SET done=1 WHERE id='two'");
  set({follow:60,events:[]});
  wait.resolve(accepted());
  await first;
  await tick();
  assert.equal(calls,1);
  assert.equal(requests.length,0);
});

test('retry connection failures only, and never replay interrupted or ambiguous alerts',async t=>{
  const {db,requests,set,tick,add}=setup(t);
  set({follow:15,events:[appointment]});
  add('interrupted',now-15*minute);
  db.prepare("INSERT INTO plannerAlerts(id,dueMs,status) VALUES('follow/interrupted',?,'sending')").run(now-15*minute);
  initPlannerAlerts(db);
  let attempts=0;
  const send=()=>{
    if (++attempts===1) throw new Error('offline',{cause:{code:'ECONNREFUSED'}});
    throw new DOMException('Timeout','TimeoutError');
  };
  await tick(now,send);
  await tick(now,send);
  await tick();
  assert.equal(attempts,2);
  assert.equal(requests.length,0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM plannerAlerts WHERE status='failed'").get().n,2);
});
