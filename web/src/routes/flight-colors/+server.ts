import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { airlineColorKey } from '$lib/flight-colors';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };
const maxBody = 65536;
const maxColors = 256;
const encoder = new TextEncoder();
const validKey = (value: string, max: number) =>
  !/[\u0000-\u001f\u007f-\u009f]|\p{Cs}/u.test(value) &&
  encoder.encode(value).length <= max;
const inputSchema = z.strictObject({
  colors: z.array(z.strictObject({ key: z.string(), color: z.string().length(7).regex(/^#[0-9a-f]{6}$/i) }))
    .max(maxColors)
});
type Color = { key: string; color: string };

const selectColors = (db: D1Database, owner: string) => db.prepare(
  'SELECT airline_key AS key,color FROM flight_colors WHERE owner=? ORDER BY airline_key'
).bind(owner);

export const GET: RequestHandler = async ({ platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Flight colors unavailable.');
  const result = await selectColors(platform.env.DB, locals.user.id).all<Color>();
  if (!result.success || !result.results) error(503, 'Flight colors unavailable.');
  return json({ colors: result.results }, { headers });
};

export const POST: RequestHandler = async ({ platform, locals, request }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Flight colors unavailable.');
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
    if (length > maxBody) {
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
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) error(400, 'Invalid flight colors.');
  const seen = new Set<string>();
  const colors: Color[] = [];
  for (const item of parsed.data.colors) {
    const key = airlineColorKey(item.key);
    if (!key || !validKey(item.key, 100) || !validKey(key, 300) || seen.has(key))
      error(400, 'Invalid flight colors.');
    seen.add(key);
    colors.push({ key, color: item.color });
  }
  const db = platform.env.DB;
  const statements = colors.map(({ key, color }) => db.prepare(
    `INSERT INTO flight_colors(owner,airline_key,color) VALUES(?,?,?)
     ON CONFLICT(owner,airline_key) DO UPDATE SET color=excluded.color`
  ).bind(locals.user.id, key, color));
  const results = await db.batch<Color>([...statements, selectColors(db, locals.user.id)]);
  const list = results[results.length - 1];
  if (results.length !== colors.length + 1 || results.some((result) => !result.success) || !list?.results)
    error(503, 'Flight colors unavailable.');
  return json({ colors: list.results }, { headers });
};
