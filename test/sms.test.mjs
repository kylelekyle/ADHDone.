import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { processSms, smsConfigured } from '../app/sms.mjs';

const env = {
  DAYMARK_PASSWORD: 'fake-planner-password-for-tests-only',
  NTFY_TOPIC: 'abcDEF_-'.repeat(4),
};
const now = Date.UTC(2026, 4, 3, 10, 45);
const accepted = () => Response.json({ event: 'message', topic: env.NTFY_TOPIC });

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
    'abcdefg'.repeat(5), env.DAYMARK_PASSWORD, topic + ' ', topic + '\n', topic + '/publish',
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
