import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { initBillAlerts, processBillAlerts, processSms, smsConfigured, testNotification } from '../app/sms.mjs';

const env = {
  ADHDONE_PASSWORD: 'fake-planner-password-for-tests-only',
  NTFY_TOPIC: 'abcDEF_-'.repeat(4),
};
const now = Date.UTC(2026, 4, 3, 10, 45);
const accepted = () => Response.json({ event: 'message', topic: env.NTFY_TOPIC });

test('the test button only sends the generic message and requires a provider receipt',async()=>{
  let calls=0;
  const send=async(url,options)=>{
    assert.equal(url,'https://ntfy.sh/'+env.NTFY_TOPIC);
    assert.equal(options.body,'A reminder is due.');
    calls++;
    return accepted();
  };
  await assert.rejects(testNotification({},send),/Set up/);
  assert.deepEqual(await testNotification(env,send),{ok:true});
  assert.equal(calls,1);
  await assert.rejects(testNotification(env,async()=>Response.json({})),/did not confirm/);
});

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE reminders (
    id TEXT PRIMARY KEY, title TEXT, note TEXT, dueMs INTEGER, done INTEGER, sms INTEGER, smsStatus TEXT
  )`);
  const insert = db.prepare('INSERT INTO reminders VALUES (?, ?, ?, ?, ?, ?, ?)');
  return {
    db,
    add(id, { title = 'Private reminder', due = now, done = 0, sms = 1, status = 'pending' } = {}) {
      insert.run(id, title, 'Sensitive note', due, done, sms, status);
    },
    state: id => db.prepare('SELECT smsStatus FROM reminders WHERE id=?').get(id)?.smsStatus,
    tick: (fetchImpl, overrides) => processSms(db, { env, now, fetchImpl, ...overrides }),
  };
}

test('the home edition accepts 32–64 allowed characters with at least eight distinct characters', () => {
  const topic = env.NTFY_TOPIC;
  for (const valid of [topic, topic + '0', topic.repeat(2)]) {
    assert.equal(smsConfigured({ ...env, NTFY_TOPIC: valid }), true);
  }
  for (const invalid of [undefined, null, 123, '', topic.slice(1), topic.repeat(2) + '0',
    'abcdefg'.repeat(5), env.ADHDONE_PASSWORD, topic + ' ', topic + '\n', topic + '/publish',
    'https://ntfy.sh/' + topic, topic + '?x', topic + ',all', topic + '#', topic + '💬']) {
    assert.equal(smsConfigured({ ...env, NTFY_TOPIC: invalid }), false);
  }
});

test('only outstanding, opted-in reminders within one hour publish a generic notification', async t => {
  const { add, tick, state } = setup(t);
  add('old', { due: now - 3_600_001 });
  add('edge', { due: now - 3_600_000 });
  add('due');
  add('future', { due: now + 1 });
  add('disabled', { sms: 0 });
  add('done', { done: 1 });
  add('failed', { status: 'failed' });
  const requests = [];
  const send = async (url, options) => {
    requests.push({ url, ...options });
    return accepted();
  };
  await tick(send);
  await tick(send);
  assert.equal(requests.length, 2);
  for (const req of requests) {
    assert.equal(req.url, 'https://ntfy.sh/' + env.NTFY_TOPIC);
    assert.equal(req.method, 'POST');
    assert.equal(req.redirect, 'error');
    assert.deepEqual(req.headers, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Title': 'Reminder',
    });
    assert.equal(req.body, 'A reminder is due.');
    assert.ok(req.signal instanceof AbortSignal);
    assert.doesNotMatch(JSON.stringify(req), /Private reminder|Sensitive note|fake-planner-password/);
  }
  assert.equal(state('old'), 'missed');
  assert.equal(state('edge'), 'sent');
  assert.equal(state('due'), 'sent');
  assert.equal(state('failed'), 'failed');
  for (const id of ['future', 'disabled', 'done']) assert.equal(state(id), 'pending');
});

test('a connection failure retries with a generic alert even when legacy options are present', async t => {
  const { add, tick, state } = setup(t);
  add('a', { title: 'Feed the cat 🐈' });
  let attempts = 0;
  const send = async (url, { body, headers }) => {
    attempts++;
    if (attempts === 1) throw new Error('offline', { cause: { code: 'ECONNREFUSED' } });
    assert.equal(url, 'https://ntfy.sh/' + env.NTFY_TOPIC);
    assert.equal(body, 'A reminder is due.');
    assert.equal(headers['X-Title'], 'Reminder');
    assert.equal(headers.Authorization, undefined);
    return accepted();
  };
  await tick(send, { env: {} });
  await tick(send, { env: { ...env, NTFY_TOPIC: 'invalid' } });
  assert.equal(attempts, 0);
  await tick(send);
  assert.equal(attempts, 1);
  assert.equal(state('a'), 'pending');
  await tick(send, { env: {
    ...env, NTFY_INCLUDE_TITLE: 'true', NTFY_URL: 'https://other.invalid/secret',
    NTFY_USER: 'unused', NTFY_PASSWORD: 'ignored',
  } });
  assert.equal(attempts, 2);
  assert.equal(state('a'), 'sent');
});

test('each tick processes at most ten messages, oldest first, and drains the backlog once', async t => {
  const { add, state, tick } = setup(t);
  for (let i = 0; i < 13; i++) add(String(i), { due: now - i });
  let calls = 0;
  const send = async () => { calls++; return accepted(); };
  await tick(send);
  assert.equal(calls, 10);
  for (let i = 0; i < 13; i++) assert.equal(state(String(i)), i < 3 ? 'pending' : 'sent');
  await tick(send);
  await tick(send);
  assert.equal(calls, 13);
  for (let i = 0; i < 13; i++) assert.equal(state(String(i)), 'sent');
});

test('overlapping ticks do not double-send or overwrite a rescheduled reminder', async t => {
  const { add, db, tick, state } = setup(t);
  add('a');
  add('b');
  const waiting = Promise.withResolvers();
  let calls = 0;
  const send = () => { calls++; return waiting.promise; };
  const first = tick(send);
  assert.equal(state('a'), 'sending');
  await tick(send);
  assert.equal(calls, 1);
  db.prepare("UPDATE reminders SET dueMs=?, smsStatus='pending' WHERE id='a'").run(now + 100);
  db.exec("UPDATE reminders SET done=1 WHERE id='b'");
  waiting.resolve(accepted());
  await first;
  assert.equal(calls, 1);
  assert.equal(state('a'), 'pending');
  assert.equal(state('b'), 'pending');
});

test('rejected, ambiguous or malformed responses fail without a duplicate publish', async t => {
  const { add, tick, state } = setup(t);
  const replies = [
    () => new Response('Private error', { status: 403 }),
    () => { throw new DOMException('timeout', 'TimeoutError'); },
    () => new Response('<html>Sign in</html>'),
    () => Response.json({ event: 'message', topic: 'different' }),
    () => Response.json({ event: 'open', topic: env.NTFY_TOPIC }),
    accepted,
  ];
  replies.forEach((_, i) => add(String(i)));
  let calls = 0;
  const send = () => replies[calls++]();
  await tick(send);
  await tick(send);
  assert.equal(calls, replies.length);
  for (let i = 0; i < replies.length - 1; i++) assert.equal(state(String(i)), 'failed');
  assert.equal(state(String(replies.length - 1)), 'sent');
});

function billSetup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE profile (id INTEGER PRIMARY KEY, value TEXT);
    INSERT INTO profile VALUES (1, '{"zone":"Europe/London"}');
    CREATE TABLE bills (id TEXT PRIMARY KEY, title TEXT, amount INTEGER, date TEXT, frequency TEXT,
      until TEXT, phone INTEGER, monthEnd INTEGER, anchorDay INTEGER, directDebit INTEGER);
    CREATE TABLE billEvents (id TEXT PRIMARY KEY, billId TEXT, date TEXT, status TEXT, amount INTEGER);`);
  initBillAlerts(db);
  const insert = db.prepare("INSERT INTO bills VALUES (?,?,98765,?,'monthly',?,?,0,?,?)");
  return {
    db,
    add(id, { date = '2026-05-01', until = null, phone = 1, directDebit = 0 } = {}) {
      insert.run(id, 'Private ' + id, date, until, phone, +date.slice(-2), directDebit);
    },
    tick: (at, fetchImpl, settings = env) => processBillAlerts(db, { now: Date.parse(at), env: settings, fetchImpl }),
  };
}

test('bill alerts follow the planner clock for each due date without disclosing bill details', async t => {
  const { db, add, tick } = billSetup(t);
  add('Rent');
  add('Disabled', { phone: 0 });
  add('Other day', { date: '2026-05-02' });
  add('Ended', { until: '2026-05-31' });
  add('Paid', { until: '2026-06-01' });
  add('Skipped', { until: '2026-06-01' });
  db.exec(`INSERT INTO billEvents VALUES ('one','Paid','2026-06-01','paid',NULL),
    ('two','Skipped','2026-06-01','skipped',NULL), ('three','Rent','2026-06-01','due',99999)`);
  const calls = [];
  const send = (url, options) => { calls.push({ url, ...options }); return accepted(); };
  await tick('2026-06-01T07:59:59Z', send);
  await tick('2026-06-01T08:00:00Z', send, {});
  assert.equal(calls.length, 0);
  await tick('2026-06-01T08:00:00Z', send);
  initBillAlerts(db);
  await tick('2026-06-01T08:59:59Z', send);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://ntfy.sh/' + env.NTFY_TOPIC);
  assert.equal(calls[0].body, 'A reminder is due.');
  assert.equal(calls[0].headers['X-Title'], 'Reminder');
  assert.doesNotMatch(JSON.stringify(calls), /Private|Rent|98765|99999|2026-06-01|fake-planner-password/);
  assert.equal(db.prepare("SELECT billId FROM billAlerts WHERE status='sent'").get().billId, 'Rent');
  await tick('2026-07-01T09:00:00Z', send); // 10am in London
  await tick('2026-12-01T08:59:00Z', send);
  assert.equal(calls.length, 1);
  await tick('2026-12-01T09:59:59Z', send);
  assert.equal(calls.length, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM billEvents').get().n, 3);
});

test('Direct Debits never send alerts, even with stale phone flags and an unpaid exception', async t => {
  const { db, add, tick } = billSetup(t);
  add('Automatic', { directDebit: 1 });
  add('Exception', { directDebit: 1 });
  add('Manual');
  db.exec("INSERT INTO billEvents VALUES ('override','Exception','2026-05-01','unpaid',NULL)");
  let calls = 0;
  const send = () => { calls++; return accepted(); };
  await tick('2026-05-01T08:10:00Z', send);
  await tick('2026-05-01T08:20:00Z', send);
  assert.equal(calls, 1);
  assert.deepEqual(db.prepare('SELECT billId FROM billAlerts').all().map(b => b.billId), ['Manual']);
});

test('overlapping bill checks claim once and respect edits during an outstanding request', async t => {
  const { db, add, tick } = billSetup(t);
  add('A', { date: '2026-01-31' });
  add('B', { date: '2026-01-31' });
  const at = '2026-02-28T09:10:00Z';
  const waiting = Promise.withResolvers();
  let calls = 0;
  const send = () => { calls++; return waiting.promise; };
  const first = tick(at, send);
  assert.equal(db.prepare("SELECT billId FROM billAlerts WHERE status='sending'").get().billId, 'A');
  await tick(at, send);
  db.exec(`UPDATE bills SET id='earlier' WHERE id='A';
    UPDATE billAlerts SET billId='earlier' WHERE billId='A';
    INSERT INTO billEvents VALUES ('paid','B','2026-02-28','paid',NULL)`);
  waiting.resolve(accepted());
  await first;
  await tick(at, send);
  assert.equal(calls, 1);
  assert.equal(db.prepare("SELECT status FROM billAlerts WHERE billId='earlier'").get().status, 'sent');
});

test('bill alerts retry failed connections but never duplicate an ambiguous delivery', async t => {
  const { db, add, tick } = billSetup(t);
  add('A');
  add('B');
  db.exec("INSERT INTO billAlerts (billId,date,status) VALUES ('B','2026-05-01','sending')");
  initBillAlerts(db);
  let calls = 0;
  const send = () => {
    if (++calls === 1) throw new Error('offline', { cause: { code: 'ECONNREFUSED' } });
    throw new DOMException('timeout', 'TimeoutError');
  };
  for (let i = 0; i < 3; i++) await tick('2026-05-01T08:10:00Z', send);
  assert.equal(calls, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM billAlerts WHERE status='failed'").get().n, 2);
});
