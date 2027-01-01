import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';

test('card ledger revision backfills and tracks all owner-scoped mutations atomically', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  const apply = async (file: string) => {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(statement).run();
  };
  await apply('migrations/0001_leaf.sql');
  await apply('migrations/0002_guards.sql');
  await db
    .prepare("INSERT INTO users(id,email) VALUES('a','a@example.test'),('b','b@example.test')")
    .run();
  const insert = db.prepare(
    `INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
     VALUES(?,?,'budget','Repayment','2026-01-01','medium','',0,?,'2026-01-01','2026-01-01')`
  );
  const details = (card: string) =>
    JSON.stringify({
      budget_type: 'card_entry',
      card_id: card,
      amount: '10',
      direction: 'transfer'
    });
  await insert.bind('old', 'a', details('card-a')).run();
  await apply('migrations/0013_card_repayment_edit.sql');
  const revision = async (owner: string, card: string) =>
    (
      await db
        .prepare('SELECT revision FROM card_ledger_revisions WHERE owner=? AND card=?')
        .bind(owner, card)
        .first<{ revision: number }>()
    )?.revision;
  assert.equal(await revision('a', 'card-a'), 1);
  assert.equal(await revision('b', 'card-a'), undefined);
  await insert.bind('new', 'a', details('card-a')).run();
  assert.equal(await revision('a', 'card-a'), 2);
  await insert.bind('other-owner', 'b', details('card-a')).run();
  assert.equal(await revision('a', 'card-a'), 2);
  assert.equal(await revision('b', 'card-a'), 1);
  await db.prepare("UPDATE items SET date='2026-02-01' WHERE id='new'").run();
  assert.ok((await revision('a', 'card-a'))! > 2);
  const beforeMove = (await revision('a', 'card-a'))!;
  await db.prepare("UPDATE items SET owner='b',details=? WHERE id='new'").bind(details('card-b')).run();
  assert.ok((await revision('a', 'card-a'))! > beforeMove);
  assert.equal(await revision('b', 'card-b'), 1);
  const beforeRollback = (await revision('b', 'card-b'))!;
  await assert.rejects(
    db.batch([
      db.prepare("DELETE FROM items WHERE id='new'"),
      db.prepare("INSERT INTO write_guard(reason) VALUES('conflict')")
    ])
  );
  assert.equal(await revision('b', 'card-b'), beforeRollback);
  assert.ok(await db.prepare("SELECT id FROM items WHERE id='new'").first());
  await db.prepare("DELETE FROM items WHERE id='new'").run();
  assert.ok((await revision('b', 'card-b'))! > beforeRollback);
  // The actual items.owner foreign key is restrictive: delete owned items first.
  await assert.rejects(db.prepare("DELETE FROM users WHERE id='a'").run());
  await db.batch([
    db.prepare("DELETE FROM items WHERE owner='a'"),
    db.prepare("DELETE FROM users WHERE id='a'")
  ]);
  assert.equal(await revision('a', 'card-a'), undefined);
  assert.equal(await revision('b', 'card-a'), 1);
});

test('card ledger revision does not prevent cascading owner deletion', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  await db.prepare('CREATE TABLE users(id TEXT PRIMARY KEY NOT NULL)').run();
  await db
    .prepare(
      `CREATE TABLE items(
    id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL
  )`
    )
    .run();
  const sql = readFileSync('migrations/0013_card_repayment_edit.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
    await db.prepare(statement).run();
  await db.prepare("INSERT INTO users(id) VALUES('a'),('b')").run();
  await db
    .prepare(
      `INSERT INTO items(id,owner,kind,details,created_at) VALUES
     ('a1','a','budget','{"budget_type":"card_entry","card_id":"shared"}','2026-01-01'),
     ('b1','b','budget','{"budget_type":"card_entry","card_id":"shared"}','2026-01-01')`
    )
    .run();
  await db.prepare("DELETE FROM users WHERE id='a'").run();
  assert.equal(await db.prepare("SELECT id FROM items WHERE owner='a'").first(), null);
  assert.equal(
    await db.prepare("SELECT owner FROM card_ledger_revisions WHERE owner='a'").first(),
    null
  );
  assert.ok(await db.prepare("SELECT id FROM items WHERE owner='b'").first());
  assert.ok(await db.prepare("SELECT owner FROM card_ledger_revisions WHERE owner='b'").first());
});
