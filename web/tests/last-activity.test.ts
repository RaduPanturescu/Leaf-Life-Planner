import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { authenticate, missingActivityColumn, recordActivity } from '../src/lib/server/auth';
import { administration } from '../src/lib/server/read';

test('activity migration, throttling, authentication and private admin projection', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const { env } = proxy;
  const db = env.DB;
  async function apply(file: string) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(statement).run();
  }
  for (const file of readdirSync('migrations').sort().filter((f) => f < '0014'))
    await apply('migrations/' + file);
  await apply('scripts/dev.sql');
  const now = Math.floor(Date.now() / 1000);
  const admin = await authenticate(db, 'admin@example.test', 'private-admin-subject', now);
  const member = await authenticate(db, 'member@example.test', 'private-member-subject', now);
  assert.equal(missingActivityColumn(new Error('database unavailable')), false);
  assert.equal(await recordActivity(db, member, 'private-member-subject', now), false);
  assert.equal((await administration(env, admin))!.activityAvailable, false);
  assert.equal(await administration(env, member), undefined);
  await apply('migrations/0014_last_activity.sql');
  assert.equal((await administration(env, admin))!.activityAvailable, true);
  assert.equal('lastActivity' in member, false);
  const value = async () => (await db.prepare('SELECT last_activity FROM users WHERE id=?')
    .bind(member.id).first<{ last_activity: number | null }>())!.last_activity;
  assert.equal(await value(), null);
  assert.equal(await administration(env, member), undefined);
  assert.equal((await administration(env, admin))!.accounts.find((a) => a.id === member.id)!.lastActivity, null);
  await assert.rejects(authenticate(db, member.email, 'wrong-subject', now));
  assert.equal(await recordActivity(db, member, 'wrong-subject', now), false);
  assert.equal(await value(), null);

  const updates = await Promise.all(Array.from({ length: 20 }, () =>
    recordActivity(db, member, 'private-member-subject', now)));
  assert.equal(updates.filter(Boolean).length, 1);
  const first = await value();
  assert.ok(first !== null && first >= now && first <= Math.floor(Date.now() / 1000));
  assert.equal(await recordActivity(db, member, 'private-member-subject', now), false);
  assert.equal(await value(), first);
  await db.prepare('UPDATE users SET last_activity=unixepoch()-301 WHERE id=?').bind(member.id).run();
  assert.equal(await recordActivity(db, member, 'private-member-subject', now), true);
  assert.equal(await recordActivity(db, admin, 'private-admin-subject', now), true);

  await db.prepare(`INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
    VALUES(?,?,'todo','PRIVATE CONTENT',NULL,'low','',0,'{}','2026','2026')`)
    .bind(crypto.randomUUID(), member.id).run();
  const data = (await administration(env, admin))!;
  assert.ok(data.accounts.find((a) => a.id === member.id)!.lastActivity);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE CONTENT|private-member-subject|private-admin-subject|ACCESS_TEAM/);
  assert.deepEqual(Object.keys(data.accounts[0]).sort(),
    ['active', 'admin', 'allowed', 'bytes', 'email', 'enrolled', 'id', 'lastActivity'].sort());

  const recorded = await value();
  await db.prepare('UPDATE users SET active=0 WHERE id=?').bind(member.id).run();
  await assert.rejects(authenticate(db, member.email, 'private-member-subject', now));
  assert.equal(await recordActivity(db, member, 'private-member-subject', now), false);
  assert.equal(await value(), recorded);
  assert.equal((await administration(env, admin))!.accounts.find((a) => a.id === member.id)!.lastActivity, recorded);
  await db.prepare('UPDATE users SET active=1, allowed=0, last_activity=NULL WHERE id=?').bind(member.id).run();
  assert.equal(await recordActivity(db, member, 'private-member-subject', now), false);
  await db.prepare('UPDATE users SET allowed=1, revoked_at=? WHERE id=?').bind(now, member.id).run();
  assert.equal(await recordActivity(db, member, 'private-member-subject', now), false);
  assert.equal(await value(), null);
});
