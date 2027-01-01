import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { GET, POST } from '../src/routes/time-sensitive-settings/+server';

test('time-sensitive settings are private, per-account and off by default', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    persist: false, remoteBindings: false, envFiles: ['tests/flights-fixture.env']
  });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of ['migrations/0001_leaf.sql', 'migrations/0011_flights.sql', 'migrations/0018_time_sensitive_settings.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  await db.prepare('INSERT INTO users(id,email,admin) VALUES(?,?,1),(?,?,0)')
    .bind('owner-a', 'a@example.test', 'owner-b', 'b@example.test').run();
  await db.prepare('INSERT INTO flight_settings(owner,enabled) VALUES(?,?)').bind('owner-a', 1).run();
  const event = (owner: string, request?: Request, demo = false) => ({
    platform: { env: { DB: db } }, locals: { demo, user: { id: owner, admin: owner === 'owner-a' } }, request
  });
  const get = (owner: string, demo = false) => GET(event(owner, undefined, demo) as Parameters<typeof GET>[0]);
  const post = async (owner: string, body: BodyInit, account = owner, demo = false, type = 'application/json') =>
    POST(event(owner, new Request('https://leaf.test/time-sensitive-settings', {
      method: 'POST', headers: { 'content-type': type, 'x-leaf-account': account }, body
    }), demo) as Parameters<typeof POST>[0]);
  const assertSettings = async (response: Response, enabled: boolean) => {
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await response.json(), { enabled });
  };
  await assertSettings(await get('owner-a'), false);
  await assertSettings(await get('owner-b'), false);
  await assertSettings(await post('owner-a', '{"enabled":true}'), true);
  await assertSettings(await get('owner-a'), true);
  await assertSettings(await get('owner-b'), false);
  await assertSettings(await post('owner-b', '{"enabled":true}'), true);
  await assertSettings(await post('owner-a', '{"enabled":false}'), false);
  await assertSettings(await get('owner-b'), true);
  assert.equal((await db.prepare('SELECT enabled FROM flight_settings WHERE owner=?')
    .bind('owner-a').first<{ enabled: number }>())?.enabled, 1);
  await assertSettings(await get('owner-b', true), false);
  await assert.rejects(post('owner-a', '{"enabled":true}', 'owner-a', true),
    (e: unknown) => (e as { status: number }).status === 503);
  await assert.rejects(post('owner-a', '{"enabled":true}', 'owner-b'),
    (e: unknown) => (e as { status: number }).status === 409);
  for (const body of ['{}', '{"enabled":"true"}', '{"enabled":1}', '{"enabled":true,"owner":"owner-b"}', '{', 'null', '[]']) {
    await assert.rejects(post('owner-a', body), (e: unknown) => (e as { status: number }).status === 400);
  }
  await assert.rejects(post('owner-a', new Uint8Array([0xff])),
    (e: unknown) => (e as { status: number }).status === 400);
  await assert.rejects(post('owner-a', '{}', 'owner-a', false, 'text/plain'),
    (e: unknown) => (e as { status: number }).status === 415);
  await assert.rejects(post('owner-a', ' '.repeat(4097)),
    (e: unknown) => (e as { status: number }).status === 413);
  await assertSettings(await get('owner-a'), false);
  await assertSettings(await get('owner-b'), true);
  await assert.rejects(db.prepare('UPDATE time_sensitive_settings SET enabled=2 WHERE owner=?').bind('owner-a').run());
});

test('time-sensitive settings fail closed without a database', async () => {
  const locals = { demo: false, user: { id: 'owner-a' } };
  await assert.rejects(async () => GET({ locals } as Parameters<typeof GET>[0]),
    (e: unknown) => (e as { status: number }).status === 503);
  await assert.rejects(async () => POST({ locals } as Parameters<typeof POST>[0]),
    (e: unknown) => (e as { status: number }).status === 503);
});
