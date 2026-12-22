import assert from 'node:assert/strict';
import { authenticate } from '../src/lib/server/auth';
import { administration, planner } from '../src/lib/server/read';
import { cleanup } from '../src/lib/server/storage';
import { command } from '../src/lib/server/validation';
import { mutate } from '../src/lib/server/write';
import { blank, type Member } from '../src/lib/model';
import { GET } from '../src/routes/file/[id]/+server';

export async function checkProfilePictures(
  env: App.Platform['env'],
  admin: Member,
  owner: Member,
  issuedAt: number
) {
  const upload = { op: 'profile_picture', action: 'upload' } as const;
  const remove = { op: 'profile_picture', action: 'remove' } as const;
  const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], 'photo.png', {
    type: 'image/png'
  });
  const jpeg = new File([new Uint8Array([255, 216, 255, 1])], 'photo.jpg', { type: 'image/jpeg' });
  const webp = new File(['RIFF1234WEBP'], 'photo.webp', { type: 'image/webp' });
  const pdf = new File(['%PDF-test'], 'photo.pdf', { type: 'application/pdf' });
  const read = () => authenticate(env.DB, owner.email, 'two', issuedAt);
  const download = async (user: Member, id: string) =>
    GET({ locals: { user }, platform: { env }, params: { id } } as Parameters<typeof GET>[0]);
  assert.ok(command.safeParse(upload).success);
  assert.ok(!command.safeParse({ ...upload, id: admin.id }).success);
  assert.ok(!command.safeParse({ ...upload, action: 'other' }).success);
  assert.equal((await read()).picture, null);
  for (const files of [
    [],
    [png, png],
    [pdf],
    [new File(['bad'], 'bad.png', { type: 'image/png' })],
    [new File([new Uint8Array(1048577)], 'large.png', { type: 'image/png' })]
  ])
    await assert.rejects(mutate(env, owner, upload, files));
  await assert.rejects(mutate(env, owner, remove, [png]));
  await assert.rejects(mutate(env, owner, { op: 'profile', name: 'No file' }, [png]));

  const doc = { ...blank('document'), title: 'Preserved item file' };
  await mutate(env, owner, { op: 'save', item: doc, keep: [] }, [pdf]);
  const item = (await planner(env.DB, owner.id)).find((i) => i.title === doc.title)!;
  const before = (await administration(env, admin))!.usage;
  await mutate(env, owner, upload, [png]);
  const first = (await read()).picture!;
  assert.deepEqual(first, { id: first.id, mime: 'image/png', bytes: png.size });
  assert.equal('subject' in (await read()), false);
  assert.equal((await authenticate(env.DB, admin.email, 'one', issuedAt)).picture, null);
  assert.equal((await download(owner, first.id)).status, 200);
  await assert.rejects(download(admin, first.id));
  assert.equal((await administration(env, admin))!.usage.used, before.used + png.size);
  assert.equal((await administration(env, admin))!.usage.reserved, before.reserved);
  await cleanup(env);
  assert.ok(await env.FILES.get(first.id));

  const orphan = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO files(id,owner,mime,bytes,created,position,state) VALUES(?,?,'image/png',?,unixepoch(),0,'trash')"
  ).bind(orphan, owner.id, png.size).run();
  await env.FILES.put(orphan, await png.arrayBuffer());
  const legacyCleanup = await env.DB.prepare(
    `UPDATE files SET state='trash' WHERE id IN (SELECT id FROM files WHERE item IS NULL
     AND (state!='pending' OR created<unixepoch()-86400) LIMIT 100) RETURNING id`
  ).all<{ id: string }>();
  assert.deepEqual(legacyCleanup.results, [{ id: orphan }]);
  await env.FILES.delete(legacyCleanup.results.map((f) => f.id));
  await env.DB.prepare("DELETE FROM files WHERE state='trash' AND id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(legacyCleanup.results.map((f) => f.id))).run();
  assert.ok(await env.FILES.get(first.id));
  assert.equal((await read()).picture?.id, first.id);

  await mutate(env, owner, upload, [jpeg]);
  const second = (await read()).picture!;
  assert.notEqual(first.id, second.id);
  assert.equal(second.mime, 'image/jpeg');
  assert.equal(await env.FILES.get(first.id), null);
  await assert.rejects(download(owner, first.id));
  assert.ok(await env.FILES.get(item.files[0].id));
  assert.equal((await administration(env, admin))!.usage.used, before.used + jpeg.size);
  const failedBucket = new Proxy(env.FILES, {
    get(target, property) {
      if (property === 'put')
        return async () => {
          throw new Error('injected R2 put failure');
        };
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  const logged: unknown[][] = [];
  const log = console.error;
  console.error = (...args) => {
    logged.push(args);
  };
  try {
    await assert.rejects(mutate({ ...env, FILES: failedBucket }, owner, upload, [png]));
  } finally {
    console.error = log;
  }
  assert.ok(logged.length);
  assert.deepEqual((await read()).picture, second);
  assert.ok(await env.FILES.get(second.id));
  assert.equal((await administration(env, admin))!.usage.used, before.used + jpeg.size);

  const deleteFailure = new Proxy(env.FILES, {
    get(target, property) {
      if (property === 'delete')
        return async () => {
          throw new Error('injected R2 delete failure');
        };
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  console.error = (...args) => {
    logged.push(args);
  };
  try {
    await mutate({ ...env, FILES: deleteFailure }, owner, remove);
  } finally {
    console.error = log;
  }
  assert.ok(logged.length >= 2);
  assert.equal((await read()).picture, null);
  assert.ok(await env.FILES.get(second.id));
  assert.equal((await administration(env, admin))!.usage.reserved, before.reserved + jpeg.size);
  assert.equal((await administration(env, admin))!.usage.used, before.used + jpeg.size);
  await cleanup(env);
  assert.equal((await administration(env, admin))!.usage.reserved, before.reserved);
  assert.equal((await administration(env, admin))!.usage.used, before.used);

  const maxBytes = new Uint8Array(1048576);
  maxBytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  await mutate(env, owner, upload, [new File([maxBytes], 'maximum.png', { type: 'image/png' })]);
  assert.equal((await read()).picture?.bytes, 1048576);
  await mutate(env, owner, remove);
  assert.equal((await read()).picture, null);
  assert.equal(await env.FILES.get(second.id), null);
  await mutate(env, owner, remove);

  const quota = (await administration(env, admin))!.usage;
  const filler = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO files(id,owner,mime,bytes,created,position,state) VALUES(?,?,'image/png',?,unixepoch(),0,'pending')"
  )
    .bind(filler, admin.id, quota.cap - quota.used)
    .run();
  await assert.rejects(mutate(env, owner, upload, [png]));
  assert.equal((await read()).picture, null);
  assert.equal((await administration(env, admin))!.usage.used, quota.cap);
  await env.DB.prepare('DELETE FROM files WHERE id=?').bind(filler).run();

  // Both writers observe the same picture before either can finish staging.
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const bucket = new Proxy(env.FILES, {
    get(target, property) {
      if (property === 'put')
        return async (...args: Parameters<R2Bucket['put']>) => {
          arrived++;
          if (arrived === 2) release();
          await gate;
          return target.put(...args);
        };
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  const raced = { ...env, FILES: bucket };
  const results = await Promise.allSettled([
    mutate(raced, { ...owner }, upload, [png]),
    mutate(raced, { ...owner }, upload, [webp])
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const winner = (await read()).picture!;
  assert.ok(await env.FILES.get(winner.id));
  const rows = await env.DB.prepare('SELECT id,state FROM files WHERE owner=? AND item IS NULL')
    .bind(owner.id)
    .all<{ id: string; state: string }>();
  assert.deepEqual(rows.results, [{ id: winner.id, state: 'ready' }]);
  assert.equal((await administration(env, admin))!.usage.reserved, before.reserved);
  assert.equal((await administration(env, admin))!.usage.used, before.used + winner.bytes);
  await mutate(env, owner, remove);
  assert.ok(await env.FILES.get(item.files[0].id));
  await mutate(env, owner, { op: 'delete', id: item.id });
}
