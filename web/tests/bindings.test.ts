import { checkLoanVersions } from './loans-bindings';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { identity, authenticate } from '../src/lib/server/auth';
import { planner, administration } from '../src/lib/server/read';
import { mutate } from '../src/lib/server/write';
import { blank, type Draft } from '../src/lib/model';
import { storageRate, GB } from '../src/lib/domain';
import { cleanup } from '../src/lib/server/storage';
import { checkPetPhotos } from './pet-bindings';
import { checkProfilePictures } from './profile-picture-bindings';
import { checkCreditCards } from './credit-bindings';
import { serializeTaskSlots } from '../src/lib/ongoing';
test('D1 and R2 with separate owners and a protected admin', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const { env } = proxy,
    db = env.DB;
  for (const file of [
    ...readdirSync('migrations')
      .sort()
      .map((f) => 'migrations/' + f),
    'scripts/dev.sql'
  ]) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? []) {
      await db.prepare(stmt).run();
    }
  }
  await assert.rejects(identity(null, 'example', 'aud'));
  const issuedAt = Math.floor(Date.now() / 1000) - 60;
  const a = await authenticate(db, 'admin@example.test', 'one', issuedAt);
  const b = await authenticate(db, 'member@example.test', 'two', issuedAt);
  await assert.rejects(authenticate(db, a.email, 'impostor', issuedAt));
  await assert.rejects(authenticate(db, 'unknown@example.test', 'three', issuedAt));
  assert.equal(await administration(env, b), undefined);
  await db
    .prepare('UPDATE users SET colors=? WHERE id=?')
    .bind(JSON.stringify({ event: '#aabbcc', todo: '#ff4782', admin: '#223344' }), b.id)
    .run();
  const legacy = await authenticate(db, b.email, 'two', issuedAt);
  assert.equal(legacy.colors.anniversary, a.colors.anniversary);
  assert.equal(legacy.colors.event, '#aabbcc');
  const palette = { event: '#abc123', todo: '#ff4782', admin: '#223344', anniversary: '#1122aa' };
  await mutate(env, b, { op: 'colors', colors: palette });
  assert.deepEqual((await authenticate(db, b.email, 'two', issuedAt)).colors, palette);
  assert.deepEqual((await authenticate(db, a.email, 'one', issuedAt)).colors, a.colors);
  await assert.rejects(mutate(env, b, { op: 'allow', email: 'guest@example.com' }));
  await assert.rejects(mutate(env, a, { op: 'account', action: 'remove', id: a.id }));
  await mutate(env, a, { op: 'allow', email: 'guest@example.com' });
  await mutate(env, a, { op: 'registration', open: false });
  await assert.rejects(authenticate(db, 'guest@example.com', 'three', issuedAt));
  await authenticate(db, b.email, 'two', issuedAt);
  await mutate(env, a, { op: 'account', action: 'disable', id: b.id });
  await assert.rejects(authenticate(db, b.email, 'two', issuedAt));
  await mutate(env, a, { op: 'account', action: 'enable', id: b.id });
  await assert.rejects(authenticate(db, b.email, 'two', issuedAt));
  await authenticate(db, b.email, 'two', issuedAt + 120);
  const doc: Draft = { ...blank('document'), title: 'Passport' };
  const save = { op: 'save' as const, item: doc, keep: [] };
  const f = new File(['%PDF-1.6 test'], 'example.pdf', { type: 'application/pdf' });
  const createId = crypto.randomUUID();
  const receipt = await mutate(env, b, { ...save, createId }, [f]);
  const [record] = await planner(db, b.id);
  assert.equal(record.id, createId);
  assert.deepEqual(receipt, { id: record.id, updated_at: record.updated_at, added: record.files });
  await assert.rejects(mutate(env, a, { ...save, createId }));
  assert.equal((await planner(db, a.id)).length, 0);
  assert.equal((await env.FILES.get(record.files[0].id))?.size, f.size);
  const activity: Draft = {
    ...doc,
    title: 'Renew',
    details: { entity_type: 'activity', activity_type: 'appointment', parent_id: record.id }
  };
  await assert.rejects(mutate(env, a, { ...save, item: activity }));
  await mutate(env, b, { ...save, item: activity });
  const del = { op: 'delete' as const, id: record.id };
  await assert.rejects(mutate(env, b, del));
  await assert.rejects(mutate(env, a, del));
  const edit = { ...save, id: record.id, version: record.updated_at, keep: [record.files[0].id] };
  await mutate(env, b, edit, [f, f]);
  const current = (await planner(db, b.id)).find((item) => item.id === record.id)!;
  const keep = [current.files[2].id];
  await mutate(env, b, { ...edit, keep, version: current.updated_at });
  const reduced = (await planner(db, b.id)).find((item) => item.id === record.id)!;
  await mutate(env, b, { ...edit, keep, version: reduced.updated_at }, [f]);
  const positions = await db
    .prepare('SELECT position FROM files WHERE item=? ORDER BY position')
    .bind(record.id)
    .all<{ position: number }>();
  assert.deepEqual(
    positions.results.map((f) => f.position),
    [2, 3]
  );
  await assert.rejects(mutate(env, b, edit));
  await mutate(env, b, {
    op: 'delete',
    id: (await planner(db, b.id)).find((i) => i.details.parent_id)!.id
  });
  await mutate(env, b, del);
  await cleanup(env);
  assert.equal(await env.FILES.get(record.files[0].id), null);
  await checkLoanVersions(env, a, b);
  await checkPetPhotos(env, a, b);
  await checkProfilePictures(env, a, b, issuedAt + 120);
  await checkCreditCards(env, b, a);
  const ongoing: Draft = { ...blank('todo'), title: 'Private ongoing task' };
  await mutate(env, b, { op: 'save', item: ongoing, keep: [] });
  const originalTask = (await planner(db, b.id)).find((item) => item.title === ongoing.title)!;
  const scheduledTask: Draft = {
    ...ongoing,
    details: { task_slots: serializeTaskSlots([{
      id: crypto.randomUUID(), date: '2026-12-24', time: '10:00', duration: 60, completed: false
    }]) }
  };
  const schedule = {
    op: 'save' as const, id: originalTask.id, version: originalTask.updated_at, item: scheduledTask, keep: []
  };
  await assert.rejects(mutate(env, a, schedule));
  await mutate(env, b, schedule);
  await assert.rejects(mutate(env, b, schedule));
  assert.equal((await planner(db, b.id)).find((item) => item.id === originalTask.id)?.details.task_slots,
    scheduledTask.details.task_slots);
  assert.equal((await planner(db, a.id)).some((item) => item.id === originalTask.id), false);
  await mutate(env, b, { op: 'save', item: { ...scheduledTask, title: 'Second ongoing task' }, keep: [] });
  const tasks = (await planner(db, b.id)).filter((item) => [ongoing.title, 'Second ongoing task'].includes(item.title));
  assert.equal(tasks.length, 2);
  const changes = tasks.map(({ id, updated_at, created_at, files, ...item }) => ({
    id, version: updated_at, item: { ...item, notes: 'must not be changed' }
  }));
  const taskSchedule = tasks.map(({ id, updated_at }) => ({ id, version: updated_at }));
  const replacement = serializeTaskSlots([{
    id: crypto.randomUUID(), date: '2026-12-24', time: '11:30', duration: 1, completed: false
  }]);
  for (const change of changes) change.item.details = { task_slots: replacement };
  await assert.rejects(mutate(env, b, { op: 'task_adjust', items: changes, schedule: taskSchedule }));
  await db.prepare('INSERT INTO time_sensitive_settings(owner,enabled) VALUES(?,1)').bind(b.id).run();
  await assert.rejects(mutate(env, a, { op: 'task_adjust', items: changes, schedule: taskSchedule }));
  await assert.rejects(mutate(env, b, {
    op: 'task_adjust', items: [changes[0], { ...changes[1], version: 'stale' }], schedule: taskSchedule
  }));
  await assert.rejects(mutate(env, b, { op: 'task_adjust', items: changes, schedule: taskSchedule.slice(0, 1) }));
  assert.equal((await planner(db, b.id)).find((item) => item.id === changes[0].id)?.details.task_slots,
    scheduledTask.details.task_slots);
  await mutate(env, b, { op: 'task_adjust', items: changes, schedule: taskSchedule });
  const adjustedTasks = (await planner(db, b.id)).filter((item) => changes.some((change) => change.id === item.id));
  assert.equal(adjustedTasks.every((item) => item.details.task_slots === replacement), true);
  assert.equal(adjustedTasks.every((item) => item.notes !== 'must not be changed'), true);
  const guarded = adjustedTasks[0];
  const { id: guardedId, updated_at: guardedVersion, created_at: guardedCreated, files: guardedFiles, ...guardedDraft } = guarded;
  const guardedSave = {
    op: 'save' as const, id: guardedId, version: guardedVersion, item: guardedDraft,
    keep: guardedFiles.map((file) => file.id), requireAdjusterDisabled: true
  };
  await assert.rejects(mutate(env, b, guardedSave));
  await db.prepare('UPDATE time_sensitive_settings SET enabled=0 WHERE owner=?').bind(b.id).run();
  await mutate(env, b, guardedSave);
  await mutate(env, b, { op: 'delete', id: originalTask.id });
  await mutate(env, b, { op: 'delete', id: tasks.find((item) => item.id !== originalTask.id)!.id });
  const list = {
    op: 'shopping' as const,
    list: 'Trip',
    rows: [
      { title: 'Apples', quantity: '2' },
      { title: 'Tea', quantity: '3 packs', category: 'Drinks' }
    ]
  };
  await mutate(env, b, list);
  await assert.rejects(mutate(env, b, list));
  await mutate(env, a, { ...list, rows: [] });
  for (const owner of [a, b]) {
    const rows = (await planner(db, owner.id)).filter((i) => i.kind === 'shopping');
    assert.equal(rows.length, owner === a ? 1 : 4);
    assert.equal(rows.filter((i) => i.details.entity_type === 'list').length, 1);
    if (owner === b) {
      assert.equal(rows.find((i) => i.title === 'Tea')?.details.quantity, '3 packs');
      assert.equal(rows.find((i) => i.title === 'Tea')?.details.category, 'Drinks');
      assert.equal(rows.find((i) => i.title === 'Drinks')?.details.entity_type, 'category');
    }
    await mutate(env, owner, { op: 'clear', list: list.list, ids: rows.map((i) => i.id) });
  }
  await mutate(env, b, {
    op: 'save',
    item: { ...blank('shopping'), title: 'Frozen', details: { entity_type: 'category', list: 'Trip' } },
    keep: []
  });
  const category = (await planner(db, b.id)).find((i) => i.title === 'Frozen')!;
  assert.equal(category.details.entity_type, 'category');
  assert.equal((await planner(db, a.id)).some((i) => i.id === category.id), false);
  await mutate(env, b, { op: 'clear', list: 'Trip', ids: [category.id] });
  const old = crypto.randomUUID(),
    emptyListId = crypto.randomUUID();
  await mutate(env, a, {
    op: 'save',
    createId: old,
    item: { ...blank('shopping'), title: 'Fruit', details: { list: 'Old list' } },
    keep: []
  });
  await mutate(env, a, { op: 'delete', id: old, emptyListId });
  assert.deepEqual((await planner(db, a.id)).find((i) => i.id === emptyListId)?.details, {
    entity_type: 'list',
    list: 'Old list'
  });
  await mutate(env, a, { op: 'delete', id: emptyListId });
  const baseline: Draft = {
    ...blank('budget', '2026-03-01'),
    title: 'Starting balance',
    details: { budget_type: 'net_worth', amount: '-4.50' }
  };
  const attempts = await Promise.allSettled(
    [1, 2].map(() => mutate(env, a, { op: 'save', item: baseline, keep: [] }))
  );
  assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1);
  const balances = (await planner(db, a.id)).filter((i) => i.details.budget_type === 'net_worth');
  assert.equal(balances.length, 1);
  await mutate(env, a, { op: 'delete', id: balances[0].id });
  const cap = {
    op: 'cap' as const,
    rate: storageRate(false),
    gb: 25,
    previous: 8 * GB,
    confirmed: false
  };
  await assert.rejects(mutate(env, a, cap));
  await mutate(env, a, { ...cap, confirmed: true });
  await assert.rejects(mutate(env, a, { ...cap, confirmed: true }));
  await db
    .prepare("INSERT INTO files VALUES('filler',?,NULL,'image/jpeg',?,unixepoch(),0,'pending')")
    .bind(a.id, 25 * GB - f.size)
    .run();
  const results = await Promise.allSettled([mutate(env, a, save, [f]), mutate(env, b, save, [f])]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await administration(env, a))!.usage.used, 25 * GB);
});

test('profile migration preserves existing item files and reservations', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const { env } = proxy;
  for (const file of ['migrations/0001_leaf.sql', 'migrations/0002_guards.sql', 'migrations/0003_session_cutoff.sql', 'scripts/dev.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? []) {
      await env.DB.prepare(stmt).run();
    }
  }
  const owner = '00000000-0000-4000-8000-000000000002';
  const id = crypto.randomUUID(), file = crypto.randomUUID(), pending = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'document','Existing',NULL,'medium','',0,'{}','2026','2026')`).bind(id, owner).run();
  await env.DB.prepare(`INSERT INTO files(id,owner,item,mime,bytes,created,position,state)
    VALUES(?,?,?,'application/pdf',5,unixepoch(),3,'ready')`).bind(file, owner, id).run();
  await env.DB.prepare(`INSERT INTO files(id,owner,mime,bytes,created,position,state)
    VALUES(?,?,'image/png',7,unixepoch(),0,'pending')`).bind(pending, owner).run();
  await env.FILES.put(file, '%PDF-');
  await env.DB.prepare(readFileSync('migrations/0004_profile_picture.sql', 'utf8')).run();
  const user = await authenticate(env.DB, 'member@example.test', 'two', Math.floor(Date.now() / 1000));
  assert.equal(user.picture, null);
  assert.deepEqual((await planner(env.DB, owner))[0].files, [{ id: file, mime: 'application/pdf', bytes: 5 }]);
  assert.equal(await (await env.FILES.get(file))!.text(), '%PDF-');
  assert.equal((await env.DB.prepare('SELECT state FROM files WHERE id=?').bind(pending).first<{ state: string }>())?.state, 'pending');
});
