import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { GET, POST } from '../src/routes/overdue-prompts/+server';
import { overdueTasks, rescheduleOverdue } from '../src/lib/overdue';
import { blank, type Item } from '../src/lib/model';
import { serializeTaskSlots } from '../src/lib/ongoing';

const slotId = '11111111-1111-4111-8111-111111111111';
const itemId = '22222222-2222-4222-8222-222222222222';
const otherId = '33333333-3333-4333-8333-333333333333';
const version = '2027-01-01T10:00:00.000Z';

test('only incomplete dated tasks and genuine overdue slots are candidates', () => {
  const task = (id: string, date: string | null, completed = false): Item => ({
    ...blank('todo', date), id, title: id, completed, files: [], created_at: version, updated_at: version
  });
  const ongoing = task('ongoing', null);
  ongoing.details.task_slots = serializeTaskSlots([
    { id: slotId, date: '2024-02-27', time: '23:30', duration: 120, completed: false },
    { id: otherId, date: '2024-02-20', time: '09:00', duration: 60, completed: true }
  ]);
  const invalid = task('bad-slots', null);
  invalid.details.task_slots = 'broken';
  const items = [task('yesterday', '2024-02-28'), task('two-days', '2024-02-27'),
    task('complete', '2024-02-20', true), task('undated', null), ongoing, invalid];
  assert.deepEqual(overdueTasks(items, '2024-02-29', new Set()).map((entry) => entry.item.id),
    ['ongoing', 'two-days']);
  assert.equal(overdueTasks(items, '2024-02-29', new Set(['ongoing']))[0].item.id, 'two-days');
  assert.equal(overdueTasks(items, '2024-02-29', new Set())[0].slot?.id, slotId);
  const entry = overdueTasks(items, '2024-02-29', new Set())[0];
  const updated = rescheduleOverdue(entry, '2024-02-29');
  const preserved = JSON.parse(updated.details!.task_slots!);
  assert.deepEqual(preserved, [
    { id: slotId, date: '2024-02-29', time: '23:30', duration: 120, completed: false },
    { id: otherId, date: '2024-02-20', time: '09:00', duration: 60, completed: true }
  ]);
  assert.equal(ongoing.details.task_slots, JSON.stringify([
    { id: slotId, date: '2024-02-27', time: '23:30', duration: 120, completed: false },
    { id: otherId, date: '2024-02-20', time: '09:00', duration: 60, completed: true }
  ]));
  assert.throws(() => rescheduleOverdue(entry, '2024-02-28'));
});

test('prompt acknowledgements are atomic, versioned and owner isolated', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    persist: false, remoteBindings: false, envFiles: ['tests/flights-fixture.env']
  });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of ['migrations/0001_leaf.sql', 'migrations/0017_overdue_prompts.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  await db.prepare('INSERT INTO users(id,email) VALUES(?,?),(?,?)')
    .bind('owner-a', 'a@example.test', 'owner-b', 'b@example.test').run();
  const today = new Date().toISOString().slice(0, 10);
  const prior = new Date(today + 'T12:00:00Z');
  prior.setUTCDate(prior.getUTCDate() - 2);
  const due = prior.toISOString().slice(0, 10);
  const insert = db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'todo','Task',?,'low','',0,?,?,?)`);
  await insert.bind(itemId, 'owner-a', due, '{}', version, version).run();
  const slots = [{ id: slotId, date: due, time: '23:30', duration: 120, completed: false }];
  await insert.bind(otherId, 'owner-a', null, JSON.stringify({ task_slots: serializeTaskSlots(slots) }), version, version).run();
  const event = (owner: string, request: Request) => ({
    platform: { env: { DB: db } }, locals: { demo: false, user: { id: owner } }, request, url: new URL(request.url)
  });
  const get = async (owner: string, account = owner, zone = 'UTC') => GET(event(owner,
    new Request('https://leaf.test/overdue-prompts?timezone=' + encodeURIComponent(zone),
      { headers: { 'x-leaf-account': account } })) as Parameters<typeof GET>[0]);
  const post = async (owner: string, body: unknown, account = owner) => POST(event(owner,
    new Request('https://leaf.test/overdue-prompts', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-leaf-account': account },
      body: JSON.stringify(body)
    })) as Parameters<typeof POST>[0]);
  const body = { timezone: 'UTC', day: today, item: itemId, version, action: 'dismiss' };
  const kiritimatiDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Kiritimati', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  assert.equal((await (await get('owner-a', 'owner-a', 'Pacific/Kiritimati')).json() as { day: string }).day,
    kiritimatiDay);
  await assert.rejects(get('owner-a', 'owner-a', 'Not/A_Timezone'),
    (error: unknown) => (error as { status: number }).status === 400);
  await assert.rejects(get('owner-a', 'owner-b'), (error: unknown) => (error as { status: number }).status === 409);
  await assert.rejects(post('owner-b', body), (error: unknown) => (error as { status: number }).status === 409);
  await assert.rejects(post('owner-a', body, 'owner-b'), (error: unknown) => (error as { status: number }).status === 409);
  await assert.rejects(post('owner-a', { ...body, day: due }), (error: unknown) => (error as { status: number }).status === 409);
  await assert.rejects(post('owner-a', { ...body, extra: true }), (error: unknown) => (error as { status: number }).status === 400);
  const concurrent = await Promise.all([post('owner-a', body), post('owner-a', body)]);
  assert.deepEqual(concurrent.map((response) => response.status), [200, 200]);
  assert.deepEqual(await (await get('owner-a')).json(), { day: today, dismissed: [itemId] });
  assert.deepEqual(await (await get('owner-b')).json(), { day: today, dismissed: [] });
  assert.equal((await db.prepare('SELECT count(*) AS n FROM overdue_prompt_dismissals')
    .first<{ n: number }>())?.n, 1);
  await db.prepare('UPDATE items SET updated_at=? WHERE id=?').bind('new-version', itemId).run();
  await assert.rejects(post('owner-a', body), (error: unknown) => (error as { status: number }).status === 409);
  await db.prepare('UPDATE items SET date=?,updated_at=? WHERE id=?').bind(today, 'moved-version', itemId).run();
  await post('owner-a', { ...body, action: 'moved', version: 'moved-version' });
  await post('owner-a', { ...body, item: otherId, slot: slotId });
  assert.equal((await (await get('owner-a')).json() as { dismissed: string[] }).dismissed.length, 2);
  await assert.rejects(post('owner-a', { ...body, item: otherId, slot: slotId, action: 'moved' }),
    (error: unknown) => (error as { status: number }).status === 409);
  slots[0].date = today;
  await db.prepare('UPDATE items SET details=?,updated_at=? WHERE id=?')
    .bind(JSON.stringify({ task_slots: serializeTaskSlots(slots) }), 'slot-version', otherId).run();
  await post('owner-a', { ...body, item: otherId, slot: slotId, action: 'moved', version: 'slot-version' });
  const raceId = '44444444-4444-4444-8444-444444444444';
  const foreignId = '55555555-5555-4555-8555-555555555555';
  await insert.bind(raceId, 'owner-a', due, '{}', version, version).run();
  await insert.bind(foreignId, 'owner-b', due, '{}', version, version).run();
  const boundaryDate = new Date(today + 'T12:00:00Z');
  boundaryDate.setUTCDate(boundaryDate.getUTCDate() - 32);
  const boundary = boundaryDate.toISOString().slice(0, 10);
  boundaryDate.setUTCDate(boundaryDate.getUTCDate() - 1);
  const old = boundaryDate.toISOString().slice(0, 10);
  const addDismissal = db.prepare('INSERT INTO overdue_prompt_dismissals(owner,item,day) VALUES(?,?,?)');
  await addDismissal.bind('owner-a', raceId, old).run();
  await addDismissal.bind('owner-a', raceId, boundary).run();
  await addDismissal.bind('owner-b', foreignId, old).run();
  const racingDb = new Proxy(db, {
    get(target, key) {
      if (key !== 'prepare') return Reflect.get(target, key, target);
      return (sql: string) => {
        const statement = target.prepare(sql);
        if (!sql.startsWith('SELECT date,completed,details')) return statement;
        return new Proxy(statement, {
          get(target, key) {
            if (key !== 'bind') return Reflect.get(target, key, target);
            return (...args: unknown[]) => {
              const bound = target.bind(...args);
              return new Proxy(bound, {
                get(target, key) {
                  if (key !== 'first') return Reflect.get(target, key, target);
                  return async () => {
                    const row = await target.first();
                    await db.prepare('UPDATE items SET updated_at=? WHERE id=?').bind('racing-version', raceId).run();
                    return row;
                  };
                }
              });
            };
          }
        });
      };
    }
  });
  const request = new Request('https://leaf.test/overdue-prompts', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-leaf-account': 'owner-a' },
    body: JSON.stringify({ ...body, item: raceId })
  });
  await assert.rejects(async () => POST({
    ...event('owner-a', request), platform: { env: { DB: racingDb } }
  } as Parameters<typeof POST>[0]), (error: unknown) => (error as { status: number }).status === 409);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM overdue_prompt_dismissals WHERE owner=? AND day=?')
    .bind('owner-a', old).first<{ n: number }>())?.n, 1);
  await post('owner-a', { ...body, item: otherId, slot: slotId, action: 'moved', version: 'slot-version' });
  assert.equal((await db.prepare('SELECT count(*) AS n FROM overdue_prompt_dismissals WHERE owner=? AND day=?')
    .bind('owner-a', old).first<{ n: number }>())?.n, 0);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM overdue_prompt_dismissals WHERE owner=? AND day=?')
    .bind('owner-a', boundary).first<{ n: number }>())?.n, 1);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM overdue_prompt_dismissals WHERE owner=? AND day=?')
    .bind('owner-b', old).first<{ n: number }>())?.n, 1);
  await db.prepare('DELETE FROM items WHERE id=?').bind(itemId).run();
  assert.deepEqual((await (await get('owner-a')).json() as { dismissed: string[] }).dismissed, [otherId]);
});
