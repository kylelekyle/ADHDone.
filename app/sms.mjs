// Outbound-only alerts. No reminder content or planner URL goes to the provider.
const MAX_AGE_MS = 60 * 60 * 1000;
const running = new WeakSet();
const CONNECT_ERRORS = new Set([
  'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
]);

export function smsConfigured(env = process.env) {
  const topic=env.NTFY_TOPIC;
  return typeof topic==='string' && /^[a-zA-Z0-9_-]{32,64}$/.test(topic) &&
    topic!==env.DAYMARK_PASSWORD && new Set(topic).size>=8;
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
      finish.run(status, item.id, item.dueMs);
      if (status === 'pending') break;
    }
  } finally {
    running.delete(db);
  }
}
