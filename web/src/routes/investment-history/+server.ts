import { error, json } from '@sveltejs/kit';
import { historyNote, investmentHistory, observeInvestmentHistory, validObservationDate } from '$lib/server/investment-history';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };

export const GET: RequestHandler = async ({ platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Investment history unavailable in preview.');
  return json({ points: await investmentHistory(platform.env.DB, locals.user.id), note: historyNote }, { headers });
};

export const POST: RequestHandler = async ({ platform, locals, request }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Investment history unavailable in preview.');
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
    if (length > 8192) { await reader.cancel(); error(413, 'Request too large.'); }
    chunks.push(value);
  }
  let input: unknown;
  try {
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { error(400, 'Malformed JSON.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== 1 || !('date' in input) || !validObservationDate(input.date))
    error(400, 'Expected a valid date within one UTC day of today.');
  const result = await observeInvestmentHistory(platform.env.DB, locals.user.id, input.date as string);
  const status = result.status === 'recorded' ? 200 : result.status === 'conflict' ? 409 :
    result.status === 'invalid_date' ? 400 : 503;
  return json({ points: await investmentHistory(platform.env.DB, locals.user.id), note: historyNote, ...result },
    { status, headers });
};
