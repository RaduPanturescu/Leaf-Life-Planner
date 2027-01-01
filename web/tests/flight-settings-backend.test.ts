import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { GET, POST } from '../src/routes/flight-settings/+server';

test('flight settings persist per user, default off and reject invalid writes', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    persist: false, remoteBindings: false, envFiles: ['tests/flights-fixture.env']
  });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of ['migrations/0001_leaf.sql', 'migrations/0011_flights.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  await db.prepare('INSERT INTO users(id,email,admin) VALUES(?,?,1),(?,?,0)')
    .bind('owner-a', 'a@example.test', 'owner-b', 'b@example.test').run();
  await db.prepare(
    `INSERT INTO flights(id,owner,date,origin,destination,updated_at) VALUES(?,?,?,?,?,?)`
  ).bind('flight-a', 'owner-a', '2024-01-01', 'A', 'B', '2024-01-01T00:00:00.000Z').run();
  const event = (owner: string, request?: Request, demo = false) => ({
    platform: { env: { DB: db } }, locals: { demo, user: { id: owner, admin: owner === 'owner-a' } }, request
  });
  const get = async (owner: string, demo = false) => GET(event(owner, undefined, demo) as Parameters<typeof GET>[0]);
  const post = async (owner: string, body: string, account = owner, demo = false, type = 'application/json') =>
    POST(event(owner, new Request('https://leaf.test/flight-settings', {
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
  await assertSettings(await get('owner-a'), false);
  await assertSettings(await get('owner-b'), true);
  assert.equal((await db.prepare('SELECT count(*) AS count FROM flights WHERE owner=?')
    .bind('owner-a').first<{ count: number }>())?.count, 1);
  await assertSettings(await get('owner-a', true), false);
  await assert.rejects(post('owner-a', '{"enabled":true}', 'owner-a', true),
    (e: unknown) => (e as { status: number }).status === 503);
  await assert.rejects(post('owner-a', '{"enabled":true}', 'owner-b'),
    (e: unknown) => (e as { status: number }).status === 409);
  for (const body of ['{}', '{"enabled":"true"}', '{"enabled":1}', '{"enabled":true,"owner":"owner-b"}', '{']) {
    await assert.rejects(post('owner-a', body), (e: unknown) => (e as { status: number }).status === 400);
  }
  await assert.rejects(post('owner-a', '{}', 'owner-a', false, 'text/plain'),
    (e: unknown) => (e as { status: number }).status === 415);
  await assert.rejects(post('owner-a', ' '.repeat(4097)),
    (e: unknown) => (e as { status: number }).status === 413);
  await assertSettings(await get('owner-a'), false);
  await assertSettings(await get('owner-b'), true);
});
