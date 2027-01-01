import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { airlineColorKey } from '../src/lib/flight-colors';
import { GET, POST } from '../src/routes/flight-colors/+server';

test('flight colors persist privately, normalize keys and reject invalid writes', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    persist: false, remoteBindings: false, envFiles: ['tests/flights-fixture.env']
  });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of ['migrations/0001_leaf.sql', 'migrations/0012_flight_colors.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  await db.prepare('INSERT INTO users(id,email,admin) VALUES(?,?,1),(?,?,0),(?,?,0)')
    .bind('owner-a', 'a@example.test', 'owner-b', 'b@example.test', 'owner-c', 'c@example.test').run();
  const event = (owner: string, request?: Request, demo = false, database: D1Database = db) => ({
    platform: { env: { DB: database } }, locals: { demo, user: { id: owner, admin: owner === 'owner-a' } }, request
  });
  const get = async (owner: string, demo = false, database = db) =>
    GET(event(owner, undefined, demo, database) as Parameters<typeof GET>[0]);
  const raw = async (owner: string, body: BodyInit, account = owner, demo = false, type = 'application/json',
    database = db) => POST(event(owner, new Request('https://leaf.test/flight-colors', {
      method: 'POST', headers: { 'content-type': type, 'x-leaf-account': account }, body
    }), demo, database) as Parameters<typeof POST>[0]);
  const post = (owner: string, input: unknown, account = owner, demo = false, database = db) =>
    raw(owner, JSON.stringify(input), account, demo, 'application/json', database);
  const status = (expected: number) => (e: unknown) => (e as { status: number }).status === expected;
  const expectColors = async (response: Response, colors: { key: string; color: string }[]) => {
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await response.json(), { colors });
  };
  const air = { key: 'air france', color: '#A1b2C3' };
  const unknown = { key: 'unknown airline', color: '#123456' };
  assert.equal(airlineColorKey('  AIR\u00a0  France  '), air.key);
  assert.equal(airlineColorKey('İ'), 'i\u0307');
  await expectColors(await get('owner-a'), []);
  await expectColors(await post('owner-a', { colors: [
    { key: '  AIR\u00a0  France  ', color: air.color }, { key: 'Unknown airline', color: unknown.color }
  ] }), [air, unknown]);
  await expectColors(await get('owner-b'), []);
  await expectColors(await post('owner-b', { colors: [{ key: 'AIR FRANCE', color: '#000000' }] }),
    [{ key: air.key, color: '#000000' }]);
  const updatedAir = { key: air.key, color: '#ffffff' };
  await expectColors(await post('owner-a', { colors: [{ key: 'Air France', color: updatedAir.color }] }),
    [updatedAir, unknown]);
  await expectColors(await post('owner-a', { colors: [] }), [updatedAir, unknown]);
  await expectColors(await get('owner-a'), [updatedAir, unknown]);
  await expectColors(await get('owner-b'), [{ key: air.key, color: '#000000' }]);
  await expectColors(await post('owner-c', { colors: [{ key: 'İ'.repeat(50), color: '#abcdef' }] }),
    [{ key: airlineColorKey('İ'.repeat(50)), color: '#abcdef' }]);

  for (const input of [
    {}, { colors: 'bad' }, { colors: [], owner: 'owner-b' },
    { colors: [{ key: 'x', color: '#abcdef', owner: 'owner-b' }] },
    { colors: [{ key: '', color: '#abcdef' }] }, { colors: [{ key: '  ', color: '#abcdef' }] },
    { colors: [{ key: 'a\nb', color: '#abcdef' }] }, { colors: [{ key: 'a\u0085b', color: '#abcdef' }] },
    { colors: [{ key: '\ud800', color: '#abcdef' }] }, { colors: [{ key: '\udc00', color: '#abcdef' }] },
    { colors: [{ key: 'é'.repeat(51), color: '#abcdef' }] },
    { colors: [{ key: 'x', color: '#abc' }] }, { colors: [{ key: 'x', color: '#12345g' }] },
    { colors: [{ key: 'x', color: '#123456\n' }] }, { colors: [{ key: 1, color: '#abcdef' }] },
    { colors: [{ key: ' Air  France ', color: '#abcdef' }, { key: 'air france', color: '#000000' }] },
    { colors: Array.from({ length: 257 }, (_, i) => ({ key: `air ${i}`, color: '#abcdef' })) }
  ]) await assert.rejects(post('owner-a', input), status(400), JSON.stringify(input));
  await assert.rejects(raw('owner-a', '{'), status(400));
  await assert.rejects(raw('owner-a', new Uint8Array([0xff])), status(400));
  await assert.rejects(raw('owner-a', '{}', 'owner-a', false, 'text/plain'), status(415));
  await assert.rejects(raw('owner-a', ' '.repeat(65537)), status(413));
  await assert.rejects(post('owner-a', { colors: [] }, 'owner-b'), status(409));
  await assert.rejects(post('owner-a', { colors: [] }, '', false), status(409));
  await assert.rejects(post('owner-a', { colors: [] }, 'owner-a', true), status(503));
  await assert.rejects(get('owner-a', true), status(503));
  await db.prepare(`CREATE TRIGGER reject_test_color BEFORE INSERT ON flight_colors
    WHEN NEW.airline_key='rejected' BEGIN SELECT RAISE(ABORT,'test failure'); END;`).run();
  await assert.rejects(post('owner-a', { colors: [
    { key: 'new airline', color: '#abcdef' }, { key: 'rejected', color: '#abcdef' }
  ] }));
  await db.prepare('DROP TRIGGER reject_test_color').run();
  await expectColors(await get('owner-a'), [updatedAir, unknown]);
  await expectColors(await get('owner-b'), [{ key: air.key, color: '#000000' }]);

  const broken = {
    prepare: () => ({ bind: () => ({ all: async () => ({ success: false }) }) }),
    batch: async () => [{ success: false }]
  } as unknown as D1Database;
  await assert.rejects(get('owner-a', false, broken), status(503));
  await assert.rejects(post('owner-a', { colors: [] }, 'owner-a', false, broken), status(503));
});
