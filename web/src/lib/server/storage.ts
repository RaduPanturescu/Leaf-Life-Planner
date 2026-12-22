import { error } from '@sveltejs/kit';
import type { Attachment, Draft } from '../model';
type Env = App.Platform['env'];
/** Conservative Leaf-only R2 operation budgets per UTC month. Failed attempts count too. */
export async function spend(db: D1Database, writes: number, reads: number) {
  const result = await db
    .prepare(
      `INSERT INTO operations (month,writes,reads) VALUES(strftime('%Y-%m','now'),?,?)
 ON CONFLICT(month) DO UPDATE SET writes=writes+excluded.writes,reads=reads+excluded.reads
 WHERE writes+excluded.writes<=100000 AND reads+excluded.reads<=1000000`
    )
    .bind(writes, reads)
    .run();
  if (!result.meta.changes) error(429, 'Monthly file operation limit reached.');
}
export async function validateFile(file: File) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (s: string, n = 0) => [...s].every((c, i) => b[i + n] === c.charCodeAt(0));
  const valid =
    file.type === 'image/png'
      ? starts('\x89PNG\r\n\x1a\n')
      : file.type === 'image/jpeg'
        ? starts('\xff\xd8\xff')
        : file.type === 'image/webp'
          ? starts('RIFF') && starts('WEBP', 8)
          : file.type === 'application/pdf' && starts('%PDF-');
  if (!valid || file.size > 5000000) error(400, 'Choose PNG, JPEG, WebP or PDF files up to 5 MB each.');
}
export function checkAttachments(item: Draft, files: Attachment[]) {
  if (!files.length) return;
  const pet = item.kind === 'pet' && item.details.entity_type === 'record';
  const photo = item.kind === 'anniversary' || pet;
  if (photo) {
    if (files.length !== 1 || files[0].bytes > 1048576 || !files[0].mime.startsWith('image/'))
      error(400, `Choose one ${pet ? 'pet' : 'birthday'} image up to 1 MiB.`);
    return;
  }
  if (!(
    item.kind === 'document' ||
    item.details.entity_type === 'activity' ||
    (item.kind === 'vehicle' && !item.details.entity_type)
  ))
    error(400, 'Attachments unavailable here.');
  const encoded = files
    .filter((f) => f.mime.startsWith('image/'))
    .reduce((n, f) => n + 4 * Math.ceil(f.bytes / 3) + ('data:' + f.mime + ';base64,').length, 0);
  if (encoded > 3 * 1048576 || files.length > 20)
    error(400, 'Use up to 20 files and 3 MiB of encoded receipt images.');
}
/** D1 reservations count against the cap before the first R2 write. */
export async function stage(env: Env, owner: string, files: File[], metadata: Attachment[]) {
  if (!files.length) return;
  await spend(env.DB, files.length, 0);
  try {
    await env.DB.batch(
      metadata.map((f) =>
        env.DB.prepare(
          "INSERT INTO files(id,owner,mime,bytes,created,position,state) VALUES(?,?,?,?,unixepoch(),0,'pending')"
        ).bind(f.id, owner, f.mime, f.bytes)
      )
    );
  } catch (e) {
    if (String(e).includes('storage full'))
      error(
        413,
        'Attachment storage is full. Free up space or ask your administrator to raise the limit.'
      );
    throw e;
  }
  try {
    for (const [index, file] of files.entries()) {
      const stored = await env.FILES.put(metadata[index].id, await file.arrayBuffer());
      if (!stored || stored.size !== file.size) error(503, 'File storage failed. Try again.');
    }
  } catch (e) {
    await env.DB.prepare(
      "UPDATE files SET state='trash' WHERE owner=? AND state='pending' AND id IN (SELECT value FROM json_each(?))"
    )
      .bind(owner, JSON.stringify(metadata.map((f) => f.id)))
      .run();
    await cleanupAfterMutation(env);
    console.error('File staging failed:', e);
    error(503, 'File storage failed. Try again.');
  }
}
/** Claim stale reservations before cleanup. Never release quota until R2 confirms deletion. */
export async function cleanup(env: Env) {
  const { results } = await env.DB.prepare(
    `UPDATE files SET state='trash' WHERE id IN (SELECT f.id FROM files f WHERE f.item IS NULL
     AND NOT EXISTS (SELECT 1 FROM users u WHERE u.picture=f.id)
     AND (f.state!='pending' OR f.created<unixepoch()-86400) LIMIT 100) RETURNING id`
  ).all<{ id: string }>();
  if (!results.length) return;
  const ids = results.map((f) => f.id);
  await env.FILES.delete(ids);
  await env.DB.prepare(
    "DELETE FROM files WHERE state='trash' AND id IN (SELECT value FROM json_each(?))"
  )
    .bind(JSON.stringify(ids))
    .run();
}
/** Cleanup is retryable; report failures without making a committed mutation look rolled back. */
export async function cleanupAfterMutation(env: Env) {
  try {
    await cleanup(env);
  } catch (e) {
    console.error('File cleanup failed; reserved storage will be retried:', e);
  }
}
