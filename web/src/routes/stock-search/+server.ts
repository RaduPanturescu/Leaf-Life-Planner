import { error, json } from '@sveltejs/kit';
import { symbol } from '$lib/server/investments';
import { MarketRetry, stockSearch } from '$lib/server/market';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Stock search unavailable in preview.');
  const params = url.searchParams;
  if ([...params.keys()].some((key) => key !== 'symbol') || params.getAll('symbol').length !== 1)
    error(400, 'Invalid stock search.');
  const parsed = symbol.safeParse(params.get('symbol')?.trim().toUpperCase());
  if (!parsed.success) error(400, 'Invalid stock search.');
  try {
    return json({ results: await stockSearch(platform.env.DB, platform.env.TWELVE_DATA_API_KEY, parsed.data) },
      { headers: { 'cache-control': 'private, no-store' } });
  } catch (e) {
    if (e instanceof MarketRetry)
      return json({ message: e.message, reason: e.reason, retryAfter: e.retryAfter },
        { status: 429, headers: { 'retry-after': String(e.retryAfter), 'cache-control': 'private, no-store' } });
    throw e;
  }
};
