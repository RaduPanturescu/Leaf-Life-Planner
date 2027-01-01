import { buildPushPayload } from '@block65/webcrypto-web-push';
import { parseTaskSlots } from '../ongoing';
import { birthdayDate, birthdayOccurrence, shift } from '../domain';
import { validPushEndpoint } from './push-validation';

type Subscription = {
  id: string; owner: string; endpoint: string; p256dh: string; auth: string;
  timezone: string; event_enabled: number; todo_enabled: number; birthday_enabled: number;
  event_time: string; todo_time: string; birthday_time: string;
};
type Item = { id: string; kind: string; date: string | null; completed: number; details: string };
type Delivery = { id: string; item: string; day: string; slot: string };

function localTime(ms: number, timezone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(ms).map(({ type, value }) => [type, value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}
function due(time: string, minute: number) {
  const target = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  // Catch up briefly after an outage or a DST spring-forward gap.
  return minute >= target && minute - target <= 120;
}
function slots(item: Item, day: string): string[] {
  if (item.kind !== 'todo' || item.date || item.completed) return [];
  try {
    const details = JSON.parse(item.details) as { task_slots?: string };
    return parseTaskSlots(details.task_slots).filter((slot) => slot.date === day && !slot.completed)
      .map((slot) => slot.id);
  } catch { return []; }
}
function birthdayTomorrow(item: Item, day: string) {
  let date: string | null | undefined;
  if (item.kind === 'anniversary') date = item.date;
  else if (item.kind === 'pet') {
    try {
      const details = JSON.parse(item.details) as { entity_type?: string; birthday?: string };
      if (details.entity_type === 'record') date = details.birthday;
    } catch { return false; }
  }
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !birthdayDate(date.slice(5, 7), date.slice(8))) return false;
  const tomorrow = shift(day, 1);
  return birthdayOccurrence(date, tomorrow.slice(0, 4)) === tomorrow;
}

export async function deliveryKind(db: D1Database, owner: string, deliveryId: string): Promise<'birthday' | 'reminder' | null> {
  const row = await db.prepare(
    `SELECT d.id,d.item,d.day,d.slot,i.kind,i.date,i.completed,i.details,
            s.event_enabled,s.todo_enabled,s.birthday_enabled,s.timezone
     FROM push_deliveries d JOIN push_subscriptions s ON s.id=d.subscription
     JOIN users u ON u.id=s.owner JOIN items i ON i.id=d.item AND i.owner=s.owner
     WHERE d.id=? AND s.owner=? AND u.active=1 AND u.allowed=1`
  ).bind(deliveryId, owner).first<Delivery & Item & {
    event_enabled: number; todo_enabled: number; birthday_enabled: number; timezone: string;
  }>();
  if (!row) return null;
  try { if (localTime(Date.now(), row.timezone).day !== row.day) return null; }
  catch { return null; }
  if (row.slot === 'birthday')
    return row.birthday_enabled && birthdayTomorrow(row, row.day) ? 'birthday' : null;
  if (row.kind === 'event')
    return row.event_enabled && !row.slot && row.date === row.day ? 'reminder' : null;
  if (row.kind !== 'todo' || !row.todo_enabled || row.completed) return null;
  return (row.slot ? slots(row, row.day).includes(row.slot) : row.date === row.day) ? 'reminder' : null;
}
export async function deliveryIsCurrent(db: D1Database, owner: string, deliveryId: string) {
  return (await deliveryKind(db, owner, deliveryId)) !== null;
}

async function send(db: D1Database, sub: Subscription, item: Item, day: string, slot: string,
  now: number, vapid: { publicKey: string; privateKey: string; subject: string }) {
  await db.prepare(
    `INSERT OR IGNORE INTO push_deliveries(id,subscription,item,day,slot) VALUES(?,?,?,?,?)`
  ).bind(crypto.randomUUID(), sub.id, item.id, day, slot).run();
  const claimed = await db.prepare(
    `UPDATE push_deliveries SET attempts=attempts+1,lease_until=?
     WHERE subscription=? AND item=? AND day=? AND slot=? AND sent=0
       AND attempts<3 AND next_attempt<=? AND lease_until<=? RETURNING id`
  ).bind(now + 60000, sub.id, item.id, day, slot, now, now).first<{ id: string }>();
  if (!claimed) return false;
  if (!validPushEndpoint(sub.endpoint)) {
    await db.prepare('UPDATE push_deliveries SET attempts=3,lease_until=0 WHERE id=?').bind(claimed.id).run();
    return true;
  }
  if (!await deliveryIsCurrent(db, sub.owner, claimed.id)) {
    await db.prepare('UPDATE push_deliveries SET attempts=3,lease_until=0 WHERE id=?').bind(claimed.id).run();
    return false;
  }
  let payload: Awaited<ReturnType<typeof buildPushPayload>>;
  try {
    payload = await buildPushPayload(
      { data: { id: claimed.id, account: sub.owner }, options: { ttl: 300, topic: claimed.id.replace(/-/g, ''), urgency: 'normal' } },
      { endpoint: sub.endpoint, expirationTime: null, keys: { p256dh: sub.p256dh, auth: sub.auth } }, vapid
    );
  } catch {
    await db.prepare('UPDATE push_deliveries SET attempts=3,lease_until=0 WHERE id=?').bind(claimed.id).run();
    return true;
  }
  let status = 0;
  try {
    const response = await fetch(sub.endpoint, { ...payload, redirect: 'error', signal: AbortSignal.timeout(10000) });
    status = response.status;
    if (response.status === 404 || response.status === 410) {
      await db.prepare('DELETE FROM push_subscriptions WHERE id=? AND endpoint=?').bind(sub.id, sub.endpoint).run();
      return false;
    }
    if (response.ok) {
      await db.prepare('UPDATE push_deliveries SET sent=1 WHERE id=?').bind(claimed.id).run();
      return false;
    }
  } catch {
    // Unknown delivery outcomes are retried with the same topic and client-side identifier.
  }
  if (status !== 0 && status !== 429 && status < 500)
    await db.prepare('UPDATE push_deliveries SET attempts=3,lease_until=0 WHERE id=?').bind(claimed.id).run();
  else
    await db.prepare('UPDATE push_deliveries SET lease_until=0,next_attempt=? WHERE id=?')
      .bind(now + 60000, claimed.id).run();
  return true;
}

export async function runScheduledPush(env: App.Platform['env'], scheduledTime: number) {
  if (!Number.isFinite(scheduledTime)) throw new RangeError('Invalid scheduled time');
  const now = Date.now();
  if (Math.abs(now - scheduledTime) > 5 * 60000) return;
  const query = `FROM push_subscriptions s JOIN users u ON u.id=s.owner
     WHERE u.active=1 AND u.allowed=1 AND (s.event_enabled=1 OR s.todo_enabled=1 OR s.birthday_enabled=1)`;
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    let active;
    try { active = await env.DB.prepare(`SELECT 1 ${query} LIMIT 1`).first(); }
    catch { throw new Error('Push delivery failed.'); }
    if (active) throw new Error('Push delivery failed.');
    return;
  }
  let subscriptions: D1Result<Subscription>;
  try { subscriptions = await env.DB.prepare(`SELECT s.* ${query}`).all<Subscription>(); }
  catch { throw new Error('Push delivery failed.'); }
  let failed = false;
  for (const sub of subscriptions.results) {
    let local: ReturnType<typeof localTime>;
    try { local = localTime(scheduledTime, sub.timezone); }
    catch { failed = true; continue; }
    const events = !!sub.event_enabled && due(sub.event_time, local.minute);
    const todos = !!sub.todo_enabled && due(sub.todo_time, local.minute);
    const birthdays = !!sub.birthday_enabled && due(sub.birthday_time, local.minute);
    if (!events && !todos && !birthdays) continue;
    let items: D1Result<Item>;
    try {
      items = await env.DB.prepare(
        `SELECT id,kind,date,completed,details FROM items
         WHERE owner=? AND ((kind='event' AND date=?) OR (kind='todo' AND completed=0 AND (date=? OR date IS NULL))
           OR (?=1 AND (kind='anniversary' OR kind='pet')))`
      ).bind(sub.owner, local.day, local.day, Number(birthdays)).all<Item>();
    } catch { failed = true; continue; }
    for (const item of items.results) {
      const occurrences = item.kind === 'event' ? (events ? [''] : []) :
        item.kind === 'todo' ? (todos ? (item.date === local.day ? [''] : slots(item, local.day)) : []) :
        birthdays && birthdayTomorrow(item, local.day) ? ['birthday'] : [];
      for (const slot of occurrences) {
        try {
          failed = await send(env.DB, sub, item, local.day, slot, Date.now(), {
            publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT
          }) || failed;
        } catch { failed = true; }
      }
    }
  }
  const cutoff = new Date(now - 8 * 86400000).toISOString().slice(0, 10);
  try { await env.DB.prepare('DELETE FROM push_deliveries WHERE day<?').bind(cutoff).run(); }
  catch { failed = true; }
  if (failed) throw new Error('Push delivery failed.');
}

/** Run independent scheduled jobs without exposing provider or database errors. */
export async function runScheduledJobs(controller: { scheduledTime: number }, env: App.Platform['env'],
  runFx?: (db: D1Database, apiKey: string | undefined, scheduledTime: number) => Promise<unknown>) {
  const results = await Promise.allSettled([
    runScheduledPush(env, controller.scheduledTime),
    ...(runFx ? [Promise.resolve().then(() => runFx(env.DB, env.TWELVE_DATA_API_KEY, controller.scheduledTime))] : [])
  ]);
  if (results.some((result) => result.status === 'rejected')) throw new Error('Scheduled job failed.');
}
