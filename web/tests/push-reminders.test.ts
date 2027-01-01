import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { validPushEndpoint, pushSettingsSchema } from '../src/lib/server/push-validation';
import { deliveryIsCurrent, runScheduledJobs, runScheduledPush } from '../src/lib/server/push';
import { GET, POST, DELETE } from '../src/routes/push/+server';
import { GET as checkDelivery } from '../src/routes/push/delivery/+server';

const b64 = (bytes: ArrayBuffer) => Buffer.from(bytes).toString('base64url');
async function keys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
  const client = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { publicKey: b64(raw), privateKey: jwk.d!, p256dh: b64(await crypto.subtle.exportKey('raw', client.publicKey)),
    auth: b64(crypto.getRandomValues(new Uint8Array(16)).buffer) };
}
async function database(t: import('node:test').TestContext) {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    configPath: 'tests/push-wrangler.jsonc', envFiles: [], persist: false, remoteBindings: false
  });
  t.after(() => proxy.dispose());
  for (const file of readdirSync('migrations').sort()) {
    const sql = readFileSync('migrations/' + file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await proxy.env.DB.prepare(stmt).run();
  }
  return proxy.env.DB;
}

test('push endpoints and keys are constrained', () => {
  for (const url of ['https://fcm.googleapis.com/fcm/send/a', 'https://updates.push.services.mozilla.com/wpush/v2/a',
    'https://web.push.apple.com/Q/a']) assert.equal(validPushEndpoint(url), true, url);
  for (const url of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com.evil.test/a',
    'https://fcm.googleapis.com@127.0.0.1/a', 'https://127.0.0.1/a',
    'https://fcm.googleapis.com:444/a', 'https://web.push.apple.com.evil.test/a',
    'https://push.apple.com/a', 'https://fcm.googleapis.com/a#x'])
    assert.equal(validPushEndpoint(url), false, url);
  assert.equal(pushSettingsSchema.safeParse({}).success, false);
});

test('birthday migration preserves existing device settings with reminders off by default', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    configPath: 'tests/push-wrangler.jsonc', envFiles: [], persist: false, remoteBindings: false
  });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of readdirSync('migrations').sort().filter((name) => name < '0019_birthday_reminders.sql')) {
    const sql = readFileSync('migrations/' + file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  const owner = crypto.randomUUID(), id = crypto.randomUUID();
  await db.prepare("INSERT INTO users(id,email) VALUES(?,'a@example.test')").bind(owner).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time)
    VALUES(?,?,'https://fcm.googleapis.com/test','key','auth','UTC',1,0,'08:00','10:00')`).bind(id, owner).run();
  const sql = readFileSync('migrations/0019_birthday_reminders.sql', 'utf8');
  for (const stmt of sql.match(/[^;]+;/g) ?? []) await db.prepare(stmt).run();
  const row = await db.prepare(`SELECT event_enabled,todo_enabled,event_time,todo_time,birthday_enabled,birthday_time
    FROM push_subscriptions WHERE id=?`).bind(id).first();
  assert.deepEqual(row, { event_enabled: 1, todo_enabled: 0, event_time: '08:00', todo_time: '10:00',
    birthday_enabled: 0, birthday_time: '09:00' });
});

test('D1 scheduler isolates accounts, retries bounded failures, checks completion, and respects DST', async (t) => {
  const db = await database(t), k = await keys();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  const owner = crypto.randomUUID(), other = crypto.randomUUID(), id = crypto.randomUUID(), item = crypto.randomUUID();
  for (const [user, email] of [[owner, 'a@example.test'], [other, 'b@example.test']])
    await db.prepare('INSERT INTO users(id,email) VALUES(?,?)').bind(user, email).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time)
    VALUES(?,?,?,?,?,'America/New_York',1,1,'09:00','09:00')`)
    .bind(id, owner, 'https://fcm.googleapis.com/fcm/send/test', k.p256dh, k.auth).run();
  await db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'todo','private title','2027-03-15','low','private notes',0,'{}','x','x')`).bind(item, owner).run();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async (_input, init) => {
    calls++;
    assert.equal(init?.redirect, 'error');
    return new Response(null, { status: calls === 1 ? 429 : 201 });
  }) as typeof fetch;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-15T12:59:00Z') });
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 0);
  t.mock.timers.setTime(Date.parse('2027-03-15T13:00:00Z'));
  await assert.rejects(runScheduledPush(env, Date.now()), { message: 'Push delivery failed.' });
  assert.equal(calls, 1);
  let delivery = await db.prepare('SELECT id FROM push_deliveries').first<{ id: string }>();
  assert.ok(delivery);
  assert.equal(await deliveryIsCurrent(db, owner, delivery.id), true);
  assert.equal(await deliveryIsCurrent(db, other, delivery.id), false);
  t.mock.timers.setTime(Date.parse('2027-03-15T13:01:00Z'));
  await runScheduledPush(env, Date.now());
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 2);
  await db.prepare('UPDATE items SET completed=1 WHERE id=?').bind(item).run();
  assert.equal(await deliveryIsCurrent(db, owner, delivery.id), false);
  await db.prepare('UPDATE items SET completed=0 WHERE id=?').bind(item).run();
  await db.prepare('UPDATE users SET active=0 WHERE id=?').bind(owner).run();
  assert.equal(await deliveryIsCurrent(db, owner, delivery.id), false);
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 2);
  await db.prepare('UPDATE users SET active=1 WHERE id=?').bind(owner).run();
  await db.prepare('DELETE FROM items WHERE id=?').bind(item).run();
  assert.equal(await deliveryIsCurrent(db, owner, delivery.id), false);
});

test('all push route operations reject missing or stale account headers', async () => {
  const owner = crypto.randomUUID();
  const locals = { user: { id: owner }, demo: false };
  const platform = { env: { DB: {} } };
  for (const [method, handler, path] of [
    ['GET', GET, '/push'], ['POST', POST, '/push'], ['DELETE', DELETE, '/push'],
    ['GET', checkDelivery, '/push/delivery']
  ] as const) {
    for (const identity of [undefined, crypto.randomUUID()]) {
      const request = new Request('https://leaf.test' + path, { method,
        headers: identity ? { 'x-leaf-account': identity } : {} });
      await assert.rejects(async () => handler({ request, locals, platform, url: new URL(request.url) } as never),
        (error: unknown) => !!error && typeof error === 'object' && 'status' in error && error.status === 409);
    }
  }
});

test('subscriptions are owned per account and an endpoint transfers only on a new opt-in', async (t) => {
  const db = await database(t), k = await keys();
  const a = crypto.randomUUID(), b = crypto.randomUUID(), first = crypto.randomUUID(), second = crypto.randomUUID();
  for (const [user, email] of [[a, 'a@example.test'], [b, 'b@example.test']])
    await db.prepare('INSERT INTO users(id,email) VALUES(?,?)').bind(user, email).run();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' };
  const settings = { id: first, endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
    p256dh: k.p256dh, auth: k.auth, timezone: 'Europe/Bucharest', eventEnabled: true,
    todoEnabled: false, eventTime: '09:00', todoTime: '09:00' };
  function event(owner: string, method: string, path: string, data?: unknown) {
    const request = new Request('https://leaf.test' + path, { method,
      headers: { 'x-leaf-account': owner, ...(data ? { 'content-type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined });
    return { request, url: new URL(request.url), locals: { user: { id: owner }, demo: false },
      platform: { env } } as never;
  }
  assert.equal((await POST(event(a, 'POST', '/push', settings))).status, 200);
  const own = await (await GET(event(a, 'GET', '/push?id=' + first))).json() as {
    settings: { birthdayEnabled: boolean; birthdayTime: string };
  };
  const foreign = await (await GET(event(b, 'GET', '/push?id=' + first))).json() as { settings: unknown };
  assert.equal(own.settings.birthdayEnabled, false);
  assert.equal(own.settings.birthdayTime, '09:00');
  await POST(event(a, 'POST', '/push', { ...settings, birthdayEnabled: true, birthdayTime: '08:30' }));
  await POST(event(a, 'POST', '/push', settings));
  const updated = await (await GET(event(a, 'GET', '/push?id=' + first))).json() as {
    settings: { birthdayEnabled: boolean; birthdayTime: string };
  };
  assert.deepEqual([updated.settings.birthdayEnabled, updated.settings.birthdayTime], [true, '08:30']);
  assert.equal(foreign.settings, null);
  await assert.rejects(async () => POST(event(b, 'POST', '/push', settings)));
  assert.equal((await POST(event(b, 'POST', '/push', { ...settings, id: second }))).status, 200);
  assert.equal((await db.prepare('SELECT owner FROM push_subscriptions WHERE endpoint=?')
    .bind(settings.endpoint).first<{ owner: string }>())?.owner, b);
  await DELETE(event(a, 'DELETE', '/push?id=' + second));
  assert.ok(await db.prepare('SELECT id FROM push_subscriptions WHERE id=?').bind(second).first());
  await DELETE(event(b, 'DELETE', '/push?id=' + second));
  assert.equal(await db.prepare('SELECT id FROM push_subscriptions WHERE id=?').bind(second).first(), null);
});

test('ongoing slots and spring-forward gap respect completion and local civil day', async (t) => {
  const db = await database(t), k = await keys(), owner = crypto.randomUUID();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  await db.prepare("INSERT INTO users(id,email) VALUES(?,'a@example.test')").bind(owner).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time)
    VALUES(?,?,?,?,?,'America/New_York',0,1,'09:00','02:30')`)
    .bind(crypto.randomUUID(), owner, 'https://fcm.googleapis.com/fcm/send/slots', k.p256dh, k.auth).run();
  const open = crypto.randomUUID(), done = crypto.randomUUID();
  const details = JSON.stringify({ task_slots: JSON.stringify([
    { id: open, date: '2027-03-14', time: '10:00', duration: 60, completed: false },
    { id: done, date: '2027-03-14', time: '11:00', duration: 60, completed: true }
  ]) });
  await db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'todo','private',NULL,'low','',0,?,'x','x')`).bind(crypto.randomUUID(), owner, details).run();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response(null, { status: 201 }); }) as typeof fetch;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-14T07:00:00Z') });
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 1);
  assert.deepEqual((await db.prepare('SELECT slot FROM push_deliveries').all<{ slot: string }>()).results,
    [{ slot: open }]);
});

test('birthday reminders cover people and pets once, on the previous local day, and revalidate edits', async (t) => {
  const db = await database(t), k = await keys(), owner = crypto.randomUUID(), other = crypto.randomUUID();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  for (const [id, email] of [[owner, 'a@example.test'], [other, 'b@example.test']])
    await db.prepare('INSERT INTO users(id,email) VALUES(?,?)').bind(id, email).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time,birthday_enabled,birthday_time)
    VALUES(?,?,?,?,?,'America/New_York',0,0,'09:00','09:00',1,'09:00')`)
    .bind(crypto.randomUUID(), owner, 'https://fcm.googleapis.com/fcm/send/birthdays', k.p256dh, k.auth).run();
  const insert = db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,?,?,?,'low','',0,?,'x','x')`);
  const person = crypto.randomUUID(), pet = crypto.randomUUID();
  await insert.bind(person, owner, 'anniversary', 'Person', '2000-03-16', '{}').run();
  await insert.bind(pet, owner, 'pet', 'Pet', null, JSON.stringify({ entity_type: 'record', birthday: '2017-03-16' })).run();
  await insert.bind(crypto.randomUUID(), owner, 'pet', 'Legacy pet', null, JSON.stringify({ birthday: '2017-03-16' })).run();
  await insert.bind(crypto.randomUUID(), other, 'anniversary', 'Other owner', '2000-03-16', '{}').run();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response(null, { status: 201 }); }) as typeof fetch;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-15T12:59:00Z') });
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 0);
  t.mock.timers.setTime(Date.parse('2027-03-15T13:00:00Z'));
  await runScheduledPush(env, Date.now());
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 2);
  const deliveries = (await db.prepare('SELECT id,item,slot FROM push_deliveries ORDER BY item')
    .all<{ id: string; item: string; slot: string }>()).results;
  assert.deepEqual(new Set(deliveries.map((entry) => entry.item)), new Set([person, pet]));
  assert.equal(deliveries.every((entry) => entry.slot === 'birthday'), true);
  for (const delivery of deliveries) {
    assert.equal(await deliveryIsCurrent(db, owner, delivery.id), true);
    assert.equal(await deliveryIsCurrent(db, other, delivery.id), false);
  }
  const personDelivery = deliveries.find((entry) => entry.item === person)!;
  const request = new Request('https://leaf.test/push/delivery?id=' + personDelivery.id, {
    headers: { 'x-leaf-account': owner }
  });
  const response = await checkDelivery({
    request, url: new URL(request.url), locals: { user: { id: owner }, demo: false }, platform: { env }
  } as never);
  assert.deepEqual(await response.json(), { current: true, type: 'birthday' });
  await db.prepare("UPDATE items SET date='2000-03-17' WHERE id=?").bind(person).run();
  assert.equal(await deliveryIsCurrent(db, owner, personDelivery.id), false);
  await db.prepare('UPDATE push_subscriptions SET birthday_enabled=0 WHERE owner=?').bind(owner).run();
  assert.equal(await deliveryIsCurrent(db, owner, deliveries.find((entry) => entry.item === pet)!.id), false);
});

test('birthday reminders handle year boundaries and leap-day observation', async (t) => {
  const db = await database(t), k = await keys(), owner = crypto.randomUUID();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  await db.prepare("INSERT INTO users(id,email) VALUES(?,'a@example.test')").bind(owner).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time,birthday_enabled,birthday_time)
    VALUES(?,?,?,?,?,'UTC',0,0,'09:00','09:00',1,'09:00')`)
    .bind(crypto.randomUUID(), owner, 'https://fcm.googleapis.com/fcm/send/leap', k.p256dh, k.auth).run();
  const insert = db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,?,'Birthday',?,'low','',0,?,'x','x')`);
  await insert.bind(crypto.randomUUID(), owner, 'anniversary', '2000-01-01', '{}').run();
  await insert.bind(crypto.randomUUID(), owner, 'anniversary', '2000-02-29', '{}').run();
  await insert.bind(crypto.randomUUID(), owner, 'pet', null, JSON.stringify({ entity_type: 'record', birthday: '2020-02-29' })).run();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response(null, { status: 201 }); }) as typeof fetch;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T09:00:00Z') });
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 1);
  t.mock.timers.setTime(Date.parse('2027-02-27T09:00:00Z'));
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 3);
  t.mock.timers.setTime(Date.parse('2028-02-28T09:00:00Z'));
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 5);
});

test('retry count is bounded and stored endpoints are revalidated before sending', async (t) => {
  const db = await database(t), k = await keys(), owner = crypto.randomUUID(), subscription = crypto.randomUUID();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  await db.prepare("INSERT INTO users(id,email) VALUES(?,'a@example.test')").bind(owner).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time)
    VALUES(?,?,?,?,?,'UTC',1,0,'09:00','09:00')`)
    .bind(subscription, owner, 'https://fcm.googleapis.com/fcm/send/one', k.p256dh, k.auth).run();
  const insert = db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'event','private','2027-01-01','low','',0,'{}','x','x')`);
  await insert.bind(crypto.randomUUID(), owner).run();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response(null, { status: 503 }); }) as typeof fetch;
  const start = Date.parse('2027-01-01T09:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: start });
  for (let minute = 0; minute < 5; minute++) {
    t.mock.timers.setTime(start + minute * 60000);
    if (minute < 3)
      await assert.rejects(runScheduledPush(env, Date.now()), { message: 'Push delivery failed.' });
    else await runScheduledPush(env, Date.now());
  }
  assert.equal(calls, 3);
  await db.prepare('UPDATE push_subscriptions SET endpoint=? WHERE id=?')
    .bind('https://127.0.0.1/private', subscription).run();
  await insert.bind(crypto.randomUUID(), owner).run();
  await assert.rejects(runScheduledPush(env, Date.now()), { message: 'Push delivery failed.' });
  assert.equal(calls, 3);
});

test('provider failures are visible without marking sent or blocking other subscriptions', async (t) => {
  const db = await database(t), k = await keys(), owner = crypto.randomUUID();
  const env = { DB: db, VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey,
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  await db.prepare("INSERT INTO users(id,email) VALUES(?,'a@example.test')").bind(owner).run();
  const subscriptions = new Map<string, string>();
  for (const status of [201, 400, 401, 403, 404, 410]) {
    const id = crypto.randomUUID(), endpoint = `https://fcm.googleapis.com/fcm/send/synthetic-${status}`;
    subscriptions.set(String(status), id);
    await db.prepare(`INSERT INTO push_subscriptions
      (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time)
      VALUES(?,?,?,?,?,'UTC',1,0,'09:00','09:00')`)
      .bind(id, owner, endpoint, k.p256dh, k.auth).run();
  }
  await db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'event','private','2027-01-01','low','',0,'{}','x','x')`).bind(crypto.randomUUID(), owner).run();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async (input) => {
    calls++;
    const status = Number(String(input).split('-').at(-1));
    return new Response('synthetic sensitive provider response', { status });
  }) as typeof fetch;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T09:00:00Z') });
  let fxCompleted = false;
  await assert.rejects(runScheduledJobs({ scheduledTime: Date.now() }, env, async () => { fxCompleted = true; }),
    { message: 'Scheduled job failed.' });
  assert.equal(fxCompleted, true);
  assert.equal(calls, 6);
  for (const status of ['400', '401', '403']) {
    const row = await db.prepare('SELECT sent,attempts FROM push_deliveries WHERE subscription=?')
      .bind(subscriptions.get(status)).first<{ sent: number; attempts: number }>();
    assert.deepEqual(row, { sent: 0, attempts: 3 });
  }
  assert.equal((await db.prepare('SELECT sent FROM push_deliveries WHERE subscription=?')
    .bind(subscriptions.get('201')).first<{ sent: number }>())?.sent, 1);
  for (const status of ['404', '410'])
    assert.equal(await db.prepare('SELECT id FROM push_subscriptions WHERE id=?')
      .bind(subscriptions.get(status)).first(), null);
  await runScheduledPush(env, Date.now());
  assert.equal(calls, 6);
});

test('missing VAPID configuration is reported only when active reminders need it', async (t) => {
  const db = await database(t), k = await keys(), owner = crypto.randomUUID();
  const env = { DB: db } as App.Platform['env'];
  const now = Date.now();
  await runScheduledPush(env, now);
  await db.prepare("INSERT INTO users(id,email) VALUES(?,'a@example.test')").bind(owner).run();
  await db.prepare(`INSERT INTO push_subscriptions
    (id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time)
    VALUES(?,?,?,?,?,'UTC',1,0,'09:00','09:00')`)
    .bind(crypto.randomUUID(), owner, 'https://fcm.googleapis.com/fcm/send/synthetic', k.p256dh, k.auth).run();
  await assert.rejects(runScheduledPush(env, Date.now()), { message: 'Push delivery failed.' });
  await db.prepare('UPDATE users SET active=0 WHERE id=?').bind(owner).run();
  await runScheduledPush(env, Date.now());
});

test('scheduler exposes a separate FX integration hook', async () => {
  const db = { prepare: () => ({ first: async () => null }) } as unknown as D1Database;
  const scheduledTime = Date.now();
  const env = { DB: db, TWELVE_DATA_API_KEY: 'synthetic' } as App.Platform['env'];
  let invoked = false;
  await runScheduledJobs({ scheduledTime }, env, async (received, key, time) => {
    invoked = true;
    assert.equal(received, db);
    assert.equal(key, 'synthetic');
    assert.equal(time, scheduledTime);
  });
  assert.equal(invoked, true);
});

test('scheduler waits for both jobs after either failure without exposing the failure', async () => {
  let completed = false;
  const db = { prepare() { throw new Error('sensitive database failure'); } } as unknown as D1Database;
  const env = { DB: db, VAPID_PUBLIC_KEY: 'synthetic', VAPID_PRIVATE_KEY: 'synthetic',
    VAPID_SUBJECT: 'mailto:admin@example.test' } as App.Platform['env'];
  await assert.rejects(runScheduledJobs({ scheduledTime: Date.now() }, env, async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    completed = true;
  }), { message: 'Scheduled job failed.' });
  assert.equal(completed, true);
  const unconfigured = { DB: db } as App.Platform['env'];
  await assert.rejects(runScheduledJobs({ scheduledTime: Date.now() }, unconfigured, () => {
    throw new Error('sensitive FX failure');
  }), { message: 'Scheduled job failed.' });
});
