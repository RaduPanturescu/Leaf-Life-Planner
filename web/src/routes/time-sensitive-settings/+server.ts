import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };
const settings = z.strictObject({ enabled: z.boolean() });

export const GET: RequestHandler = async ({ platform, locals }) => {
  if (locals.demo) return json({ enabled: false }, { headers });
  if (!platform?.env.DB) error(503, 'Time-sensitive settings unavailable.');
  const row = await platform.env.DB.prepare('SELECT enabled FROM time_sensitive_settings WHERE owner=?')
    .bind(locals.user.id).first<{ enabled: number }>();
  return json({ enabled: row?.enabled === 1 }, { headers });
};

export const POST: RequestHandler = async ({ platform, locals, request }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Time-sensitive settings unavailable in preview.');
  if (request.headers.get('x-leaf-account') !== locals.user.id)
    error(409, 'The signed-in account changed. Reload before continuing.');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? ''))
    error(415, 'Expected JSON.');
  const reader = request.body?.getReader();
  if (!reader) error(400, 'Expected JSON.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 4096) {
      await reader.cancel();
      error(413, 'Request too large.');
    }
    chunks.push(value);
  }
  let input: unknown;
  try {
    const body = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    error(400, 'Malformed JSON.');
  }
  const parsed = settings.safeParse(input);
  if (!parsed.success) error(400, 'Invalid time-sensitive settings.');
  const row = await platform.env.DB.prepare(
    `INSERT INTO time_sensitive_settings(owner,enabled) VALUES(?,?)
     ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled RETURNING enabled`
  ).bind(locals.user.id, Number(parsed.data.enabled)).first<{ enabled: number }>();
  return json({ enabled: row?.enabled === 1 }, { headers });
};
