import { error, json } from '@sveltejs/kit';
import { market, marketQuery, MarketRetry } from '$lib/server/market';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Market data unavailable in preview.');
  const params = url.searchParams;
  if ([...params.keys()].some((k) => !['symbol', 'exchange', 'currency', 'refresh'].includes(k)) ||
      ['symbol', 'currency'].some((k) => params.getAll(k).length !== 1) ||
      params.getAll('exchange').length > 1 || params.getAll('refresh').length > 1 ||
      (params.has('refresh') && params.get('refresh') !== '1'))
    error(400, 'Invalid market query.');
  const parsed = marketQuery.safeParse({
    symbol: params.get('symbol'), exchange: params.get('exchange') ?? '', currency: params.get('currency')
  });
  if (!parsed.success) error(400, 'Invalid market query.');
  try {
    const data = await market(platform.env.DB, platform.env.TWELVE_DATA_API_KEY, parsed.data, params.has('refresh'));
    return json({ ...data, dividendYield: null, dividendPercent: null, dividendStatus: 'unavailable' },
      { headers: { 'cache-control': 'private, no-store' } });
  } catch (e) {
    if (e instanceof MarketRetry)
      return json({ message: e.message, reason: e.reason, retryAfter: e.retryAfter },
        { status: 429, headers: { 'retry-after': String(e.retryAfter), 'cache-control': 'private, no-store' } });
    throw e;
  }
};
