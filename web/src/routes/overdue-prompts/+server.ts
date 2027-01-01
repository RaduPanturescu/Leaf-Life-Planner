import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { parseTaskSlots } from '$lib/ongoing';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };
const input = z.strictObject({
  timezone: z.string().min(1).max(100),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  item: z.string().uuid(),
  version: z.string().min(1).max(100),
  action: z.enum(['dismiss', 'moved']),
  slot: z.string().uuid().optional()
});

function localDay(timezone: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  } catch {
    error(400, 'Invalid time zone.');
  }
}

function account(request: Request, locals: App.Locals, platform: App.Platform | undefined) {
  if (request.headers.get('x-leaf-account') !== locals.user.id)
    error(409, 'The signed-in account changed. Reload before continuing.');
  if (locals.demo || !platform?.env.DB) error(503, 'Overdue prompts unavailable.');
  return platform.env.DB;
}

export const GET: RequestHandler = async ({ request, locals, platform, url }) => {
  const db = account(request, locals, platform);
  const timezone = url.searchParams.get('timezone');
  if (!timezone || timezone.length > 100 || [...url.searchParams.keys()].some((key) => key !== 'timezone') ||
      url.searchParams.getAll('timezone').length !== 1) error(400, 'Invalid time zone.');
  const day = localDay(timezone);
  const rows = await db.prepare('SELECT item FROM overdue_prompt_dismissals WHERE owner=? AND day=?')
    .bind(locals.user.id, day).all<{ item: string }>();
  return json({ day, dismissed: rows.results.map((row) => row.item) }, { headers });
};

export const POST: RequestHandler = async ({ request, locals, platform }) => {
  const db = account(request, locals, platform);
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
    if (length > 4096) { await reader.cancel(); error(413, 'Request too large.'); }
    chunks.push(value);
  }
  let raw: unknown;
  try {
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { error(400, 'Malformed JSON.'); }
  const parsed = input.safeParse(raw);
  if (!parsed.success) error(400, 'Invalid overdue prompt.');
  const value = parsed.data;
  if (value.day !== localDay(value.timezone)) error(409, 'The day changed. Refresh the reminders.');
  const row = await db.prepare(
    "SELECT date,completed,details FROM items WHERE owner=? AND id=? AND kind='todo' AND updated_at=?"
  ).bind(locals.user.id, value.item, value.version)
    .first<{ date: string | null; completed: number; details: string }>();
  if (!row || row.completed) error(409, 'This task changed. Reload before continuing.');
  const cutoff = new Date(value.day + 'T12:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate() - 2);
  const limit = cutoff.toISOString().slice(0, 10);
  let valid = false;
  if (row.date) {
    const date = new Date(row.date + 'T12:00:00Z');
    valid = /^\d{4}-\d{2}-\d{2}$/.test(row.date) && !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === row.date && !value.slot &&
      (value.action === 'dismiss' ? row.date <= limit : row.date === value.day);
  } else if (value.slot) {
    try {
      const details = JSON.parse(row.details) as { task_slots?: string };
      const slot = parseTaskSlots(details.task_slots).find((entry) => entry.id === value.slot);
      valid = !!slot && !slot.completed &&
        (value.action === 'dismiss' ? slot.date <= limit : slot.date === value.day);
    } catch { valid = false; }
  }
  if (!valid) error(409, 'This task is no longer eligible for this reminder.');
  const retention = new Date(value.day + 'T12:00:00Z');
  retention.setUTCDate(retention.getUTCDate() - 32);
  const [saved] = await db.batch<{ item: string }>([
    db.prepare(
      `INSERT INTO overdue_prompt_dismissals(owner,item,day)
       SELECT owner,id,? FROM items WHERE owner=? AND id=? AND kind='todo' AND completed=0 AND updated_at=?
       ON CONFLICT(owner,item,day) DO UPDATE SET day=excluded.day RETURNING item`
    ).bind(value.day, locals.user.id, value.item, value.version),
    db.prepare('DELETE FROM overdue_prompt_dismissals WHERE owner=? AND day<? AND changes()>0')
      .bind(locals.user.id, retention.toISOString().slice(0, 10))
  ]);
  if (!saved.results.length) error(409, 'This task changed. Reload before continuing.');
  return json({ dismissed: saved.results[0].item, day: value.day }, { headers });
};
