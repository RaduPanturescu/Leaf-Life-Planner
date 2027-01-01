import { error, json } from '@sveltejs/kit';
import { pushSettingsSchema } from '$lib/server/push-validation';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };
function account(request: Request, locals: App.Locals, platform: App.Platform | undefined) {
  if (request.headers.get('x-leaf-account') !== locals.user.id)
    error(409, 'The signed-in account changed. Reload before continuing.');
  if (locals.demo || !platform?.env.DB) error(503, 'Reminders are unavailable.');
  return platform.env;
}

export const GET: RequestHandler = async ({ request, locals, platform, url }) => {
  const env = account(request, locals, platform);
  const id = url.searchParams.get('id') ?? '';
  const row = await env.DB.prepare(
    `SELECT event_enabled, todo_enabled, event_time, todo_time, birthday_enabled, birthday_time, timezone
     FROM push_subscriptions WHERE id=? AND owner=?`
  ).bind(id, locals.user.id).first<{
    event_enabled: number; todo_enabled: number; event_time: string; todo_time: string;
    birthday_enabled: number; birthday_time: string; timezone: string;
  }>();
  return json({ publicKey: env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? env.VAPID_PUBLIC_KEY || null : null, settings: row ? {
    eventEnabled: !!row.event_enabled, todoEnabled: !!row.todo_enabled,
    eventTime: row.event_time, todoTime: row.todo_time,
    birthdayEnabled: !!row.birthday_enabled, birthdayTime: row.birthday_time, timezone: row.timezone
  } : null }, { headers });
};

async function body(request: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? ''))
    error(415, 'Expected JSON.');
  const reader = request.body?.getReader();
  if (!reader) error(400, 'Expected JSON.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > 8192) { await reader.cancel(); error(413, 'Request too large.'); }
    chunks.push(part.value);
  }
  try {
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
  } catch { error(400, 'Malformed JSON.'); }
}

export const POST: RequestHandler = async ({ request, locals, platform }) => {
  const env = account(request, locals, platform);
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT)
    error(503, 'Reminders are not configured.');
  const parsed = pushSettingsSchema.safeParse(await body(request));
  if (!parsed.success) error(400, 'Invalid reminder settings.');
  const s = parsed.data;
  const existing = await env.DB.prepare('SELECT owner FROM push_subscriptions WHERE id=?')
    .bind(s.id).first<{ owner: string }>();
  if (existing && existing.owner !== locals.user.id) error(409, 'Device belongs to another account.');
  const result = await env.DB.batch([
    env.DB.prepare(`DELETE FROM push_subscriptions WHERE endpoint=? AND id<>?
      AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE id=? AND owner<>?)`)
      .bind(s.endpoint, s.id, s.id, locals.user.id),
    env.DB.prepare(
      `INSERT INTO push_subscriptions(id,owner,endpoint,p256dh,auth,timezone,event_enabled,todo_enabled,event_time,todo_time,birthday_enabled,birthday_time)
       VALUES(?,?,?,?,?,?,?,?,?,?,COALESCE(?,0),COALESCE(?,'09:00'))
       ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,p256dh=excluded.p256dh,
       auth=excluded.auth,timezone=excluded.timezone,event_enabled=excluded.event_enabled,
       todo_enabled=excluded.todo_enabled,event_time=excluded.event_time,todo_time=excluded.todo_time,
       birthday_enabled=COALESCE(?,push_subscriptions.birthday_enabled),
       birthday_time=COALESCE(?,push_subscriptions.birthday_time)
       WHERE owner=excluded.owner`
    ).bind(s.id, locals.user.id, s.endpoint, s.p256dh, s.auth, s.timezone,
      Number(s.eventEnabled), Number(s.todoEnabled), s.eventTime, s.todoTime,
      s.birthdayEnabled === undefined ? null : Number(s.birthdayEnabled), s.birthdayTime ?? null,
      s.birthdayEnabled === undefined ? null : Number(s.birthdayEnabled), s.birthdayTime ?? null)
  ]);
  if (!result[1].meta.changes) error(409, 'Device belongs to another account.');
  return json({ ok: true }, { headers });
};

export const DELETE: RequestHandler = async ({ request, locals, platform, url }) => {
  const env = account(request, locals, platform);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE id=? AND owner=?')
    .bind(url.searchParams.get('id') ?? '', locals.user.id).run();
  return json({ ok: true }, { headers });
};
