import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { flightCommand, type Flight } from '../src/lib/flights';
import { GET, POST } from '../src/routes/flights/+server';

test('flights: CRUD, isolation, concurrency and validation', async (t) => {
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
  const event = (owner: string, request?: Request, demo = false) => ({
    platform: { env: { DB: db } }, locals: { demo, user: { id: owner, admin: owner === 'owner-a' } }, request
  });
  const post = async (owner: string, input: unknown, account = owner) => POST(event(owner,
    new Request('https://leaf.test/flights', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-leaf-account': account },
      body: JSON.stringify(input) })) as Parameters<typeof POST>[0]);
  const get = (owner: string) => GET(event(owner) as Parameters<typeof GET>[0]);
  const sample = { date: '2024-02-29', origin: 'Bucharest', destination: 'Paris' };
  const createdResponse = await post('owner-a', { action: 'save', flight: sample });
  assert.equal(createdResponse.headers.get('cache-control'), 'private, no-store');
  const created = await createdResponse.json() as { flights: Flight[] };
  assert.equal(created.flights.length, 1);
  const first = created.flights[0];
  assert.deepEqual(first, { ...sample, id: first.id, updatedAt: first.updatedAt,
    airline: '', flightNumber: '', notes: '' });
  assert.deepEqual(await (await get('owner-b')).json(), { flights: [] });
  assert.equal((await get('owner-a')).headers.get('cache-control'), 'private, no-store');
  const duplicate = await post('owner-a', { action: 'save', flight: sample });
  assert.equal(((await duplicate.json()) as { flights: Flight[] }).flights.length, 2);
  const bResponse = await post('owner-b', { action: 'save', flight: sample });
  const bFlight = ((await bResponse.json()) as { flights: Flight[] }).flights[0];
  const conflict = (e: unknown) => (e as { status: number }).status === 409;
  await assert.rejects(post('owner-a', { action: 'delete', id: bFlight.id, updatedAt: bFlight.updatedAt }), conflict);
  await assert.rejects(post('owner-a', { action: 'save', flight: { ...bFlight, origin: 'Other' } }), conflict);
  await assert.rejects(post('owner-b', { action: 'delete', id: first.id, updatedAt: first.updatedAt }), conflict);
  const updates = await Promise.allSettled(['London', 'Rome'].map((origin) =>
    post('owner-a', { action: 'save', flight: { ...first, origin, airline: 'Air',
      flightNumber: 'AB123', notes: 'Line one\nLine two' } })));
  assert.equal(updates.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(updates.filter((result) => result.status === 'rejected' && conflict(result.reason)).length, 1);
  const current = ((await (await get('owner-a')).json()) as { flights: Flight[] }).flights
    .find((flight) => flight.id === first.id)!;
  assert.notEqual(current.updatedAt, first.updatedAt);
  assert.equal(current.notes, 'Line one\nLine two');
  await assert.rejects(post('owner-a', { action: 'delete', id: first.id, updatedAt: first.updatedAt }), conflict);
  await assert.rejects(post('owner-a', { action: 'save', flight: first }), conflict);
  const deletions = await Promise.allSettled([1, 2].map(() =>
    post('owner-a', { action: 'delete', id: current.id, updatedAt: current.updatedAt })));
  assert.equal(deletions.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(deletions.filter((result) => result.status === 'rejected' && conflict(result.reason)).length, 1);
  assert.equal(((await (await get('owner-a')).json()) as { flights: Flight[] }).flights.length, 1);
  assert.deepEqual(((await (await get('owner-b')).json()) as { flights: Flight[] }).flights, [bFlight]);

  const valid = (flight: unknown) => flightCommand.safeParse({ action: 'save', flight }).success;
  for (const invalid of [
    { ...sample, date: '2023-02-29' }, { ...sample, date: '0000-01-01' },
    { ...sample, date: '2024-2-01' }, { ...sample, origin: '  ' },
    { ...sample, destination: 'é'.repeat(51) }, { ...sample, airline: 'a'.repeat(101) },
    { ...sample, flightNumber: '✈'.repeat(14) }, { ...sample, notes: 'x'.repeat(4001) },
    { ...sample, origin: 'Bad\u0000' }, { ...sample, notes: '\ud800' },
    { ...sample, id: first.id }, { ...sample, updatedAt: first.updatedAt },
    { ...sample, owner: 'owner-b' }
  ]) assert.equal(valid(invalid), false, JSON.stringify(invalid));
  assert.equal(valid({ ...sample, notes: 'é'.repeat(2000), airline: 'é'.repeat(50) }), true);
  assert.equal(flightCommand.safeParse({ action: 'delete', id: first.id, updatedAt: 'bad' }).success, false);
  await assert.rejects(post('owner-a', { action: 'save', flight: { ...sample, date: 'invalid' } }),
    (e: unknown) => (e as { status: number }).status === 400);
  await assert.rejects(post('owner-a', { action: 'save', flight: sample }, 'owner-b'), conflict);
  await assert.rejects(async () => GET(event('owner-a', undefined, true) as Parameters<typeof GET>[0]),
    (e: unknown) => (e as { status: number }).status === 503);
  const raw = async (body: string, type = 'application/json') => POST(event('owner-a', new Request(
    'https://leaf.test/flights', { method: 'POST', headers: { 'content-type': type, 'x-leaf-account': 'owner-a' }, body }
  )) as Parameters<typeof POST>[0]);
  await assert.rejects(raw('{'), (e: unknown) => (e as { status: number }).status === 400);
  await assert.rejects(raw('{}', 'text/plain'), (e: unknown) => (e as { status: number }).status === 415);
  await assert.rejects(raw(' '.repeat(65537)), (e: unknown) => (e as { status: number }).status === 413);
});
