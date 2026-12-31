// Outbound-only alerts. No reminder content or planner URL goes to the provider.
import { billsBetween } from './public/bills.mjs';
import { phoneEvents } from './public/planner.mjs';
import { previousKey } from './upgrade.mjs';
import { dateInZone, timeInZone } from './public/pay.mjs';

const MAX_AGE_MS = 60 * 60 * 1000;
const running = new WeakSet();
const runningBills = new WeakSet();
const runningPlanner = new WeakSet();
const rememberDelivery = new WeakMap();
const CONNECT_ERRORS = new Set([
  'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
]);

export function smsConfigured(env = process.env) {
  const topic=env.NTFY_TOPIC;
  return typeof topic==='string' && /^[a-zA-Z0-9_-]{32,64}$/.test(topic) &&
    topic!==env.ADHDONE_PASSWORD && topic!==env[previousKey] && new Set(topic).size>=8;
}

export async function testNotification(env=process.env, fetchImpl=fetch) {
  if (!smsConfigured(env)) throw new RangeError('Set up ntfy before sending a test.');
  if (await submit(env,fetchImpl) !== 'sent') throw new RangeError('ntfy did not confirm the test. Check the NAS connection and try again.');
  return {ok:true};
}

async function submit(env, fetchImpl) {
  try {
    const response = await fetchImpl('https://ntfy.sh/'+env.NTFY_TOPIC, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Title': 'Reminder',
      },
      body: 'A reminder is due.',
    });
    if (!response.ok) {
      await response.body?.cancel();
      return 'failed';
    }
    const receipt = await response.json();
    return receipt.event === 'message' && receipt.topic === env.NTFY_TOPIC
      ? 'sent' : 'failed';
  } catch (error) {
    // Retry only a failed connection, never a request that may have been accepted.
    return CONNECT_ERRORS.has(error?.cause?.code) ? 'pending' : 'failed';
  }
}

export async function processSms(db, { env = process.env, now, fetchImpl = fetch } = {}) {
  if (running.has(db)) return;
  running.add(db);
  try {
    db.prepare(`UPDATE reminders SET smsStatus='missed'
      WHERE done=0 AND sms=1 AND smsStatus='pending' AND dueMs < ?`)
      .run((now ?? Date.now()) - MAX_AGE_MS);
    if (!smsConfigured(env)) return;

    // Claim one row atomically, releasing the DB before the network request.
    const claim = db.prepare(`UPDATE reminders SET smsStatus='sending'
      WHERE id=(SELECT id FROM reminders
        WHERE done=0 AND sms=1 AND smsStatus='pending' AND dueMs BETWEEN ? AND ?
        ORDER BY dueMs, id LIMIT 1)
      RETURNING id, dueMs`);
    const finish = db.prepare(`UPDATE reminders SET smsStatus=?
      WHERE id=? AND dueMs=? AND sms=1 AND smsStatus='sending'`);
    for (let i = 0; i < 10; i++) {
      const timestamp = now ?? Date.now();
      const item = claim.get(timestamp - MAX_AGE_MS, timestamp);
      if (!item) break;
      const status = await submit(env, fetchImpl);
      const {changes} = finish.run(status, item.id, item.dueMs);
      if (changes && status === 'sent') {
        // A NAS coming back online can send a reminder late. Give the user
        // the whole follow-up interval after the provider actually accepted it.
        rememberDelivery.get(db)?.run('follow/'+item.id,item.dueMs,now ?? Date.now());
      }
      if (status === 'pending') break;
    }
  } finally {
    running.delete(db);
  }
}

// An occurrence only exists on demand, so keep the delivery claim separately
// from the user's payment history. Never retry an interrupted network request.
export function initBillAlerts(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS billAlerts (
    id INTEGER PRIMARY KEY, billId TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL,
    UNIQUE (billId, date)
  );
  UPDATE billAlerts SET status='failed' WHERE status='sending';`);
}

// A claim is identified by the occurrence, independent of the follow-up setting.
// Snoozing creates a new due time. An edit or a restore that retains the same
// occurrence cannot replay an already attempted or interrupted delivery.
export function initPlannerAlerts(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS plannerAlerts (
    id TEXT NOT NULL, dueMs INTEGER NOT NULL, firstSent INTEGER, status TEXT NOT NULL,
    PRIMARY KEY (id, dueMs)
  );
  UPDATE plannerAlerts SET status='failed' WHERE status='sending';`);
  rememberDelivery.set(db,db.prepare(`INSERT OR IGNORE INTO plannerAlerts (id,dueMs,firstSent,status)
    VALUES (?,?,?,'pending')`));
}

export async function processPlannerAlerts(db, { env = process.env, now, fetchImpl = fetch } = {}) {
  if (!smsConfigured(env) || runningPlanner.has(db)) return;
  runningPlanner.add(db);
  try {
    const profile = db.prepare(`SELECT json_extract(value,'$.zone') AS zone,
      json_extract(value,'$.planner') AS planner FROM profile WHERE id=1`);
    const follow = db.prepare(`SELECT 'follow/'||r.id AS id, r.dueMs AS due FROM reminders r
      LEFT JOIN plannerAlerts a ON a.id='follow/'||r.id AND a.dueMs=r.dueMs
      WHERE r.sms=1 AND r.done=0 AND r.smsStatus='sent' AND r.dueMs BETWEEN ? AND ?
        AND (a.status IS NULL OR a.status='pending') AND (a.firstSent IS NULL OR a.firstSent<=?)
      ORDER BY r.dueMs,r.id LIMIT 1`);
    const claim = db.prepare(`INSERT INTO plannerAlerts (id,dueMs,status) VALUES (?,?,'sending')
      ON CONFLICT(id,dueMs) DO UPDATE SET status='sending' WHERE status='pending'
      RETURNING id`);
    const finish = db.prepare(`UPDATE plannerAlerts SET status=?
      WHERE id=? AND dueMs=? AND status='sending'`);
    for (let count=0; count<10; count++) {
      // Re-read opt-ins and due times after each asynchronous request.
      const timestamp = now ?? Date.now();
      const {zone,planner} = profile.get();
      if (!planner) return;
      const settings = {zone:zone ?? 'Etc/GMT',planner:JSON.parse(planner)};
      const due = settings.planner.events?.length ? phoneEvents(settings,timestamp) : [];
      const minutes = settings.planner.follow;
      if ([15,30,60].includes(minutes)) {
        const cutoff = timestamp - minutes*60000;
        const reminder = follow.get(cutoff-MAX_AGE_MS,cutoff,cutoff);
        if (reminder) due.push(reminder);
      }
      const item = due.sort((a,b)=>a.due-b.due).find(row=>claim.get(row.id,row.due));
      if (!item) return;
      const status = await submit(env,fetchImpl);
      finish.run(status,item.id,item.due);
      if (status === 'pending') return;
    }
  } finally {
    runningPlanner.delete(db);
  }
}

export async function processBillAlerts(db, { env = process.env, now, fetchImpl = fetch } = {}) {
  if (!smsConfigured(env) || runningBills.has(db)) return;
  runningBills.add(db);
  try {
    // Recheck the clock and schedule after each request. A different bill
    // may have been paid, skipped, rescheduled or switched off while waiting.
    for (let i = 0; i < 10; i++) {
      const timestamp = now ?? Date.now();
      const zone = db.prepare("SELECT json_extract(value,'$.zone') AS zone FROM profile WHERE id=1").get().zone ?? 'Etc/GMT';
      if (!timeInZone(timestamp, zone).startsWith('09:')) return;
      const date = dateInZone(timestamp, zone);
      const bills = db.prepare(`SELECT * FROM bills WHERE phone=1 AND directDebit=0 AND date<=? AND (until IS NULL OR until>=?)
        AND NOT EXISTS (SELECT 1 FROM billAlerts WHERE billId=bills.id AND date=?)`).all(date, date, date);
      if (!bills.length) return;
      const billEvents = db.prepare('SELECT * FROM billEvents WHERE date=?').all(date);
      const due = billsBetween({ bills, billEvents, settings:{zone} }, date, date, timestamp).find(b => b.status === 'due');
      if (!due) return;
      const claim = db.prepare(`INSERT OR IGNORE INTO billAlerts (billId,date,status)
        VALUES (?,?,'sending') RETURNING id`).get(due.billId, date);
      if (!claim) continue;
      // A series edit can move an occurrence to a new billId, but its claim
      // still has the same row id. Release it only for a failed connection.
      const status = await submit(env, fetchImpl);
      if (status === 'pending') {
        db.prepare("DELETE FROM billAlerts WHERE id=? AND status='sending'").run(claim.id);
        return;
      }
      db.prepare("UPDATE billAlerts SET status=? WHERE id=? AND status='sending'").run(status, claim.id);
    }
  } finally {
    runningBills.delete(db);
  }
}
