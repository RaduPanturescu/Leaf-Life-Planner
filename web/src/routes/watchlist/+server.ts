import { error, json } from '@sveltejs/kit';
import { changeWatchlist, watchlist, watchlistCommand } from '$lib/server/watchlist';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Watchlist unavailable in preview.');
  return json({ watchlist: await watchlist(platform.env.DB, locals.user.id) },
    { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ platform, locals, request }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Watchlist unavailable in preview.');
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
    if (length > 8192) {
      await reader.cancel();
      error(413, 'Request too large.');
    }
    chunks.push(value);
  }
  let input: unknown;
  try {
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    error(400, 'Malformed JSON.');
  }
  const parsed = watchlistCommand.safeParse(input);
  if (!parsed.success) error(400, 'Invalid watchlist command.');
  return json({ watchlist: await changeWatchlist(platform.env.DB, locals.user.id, parsed.data) },
    { headers: { 'cache-control': 'private, no-store' } });
};
