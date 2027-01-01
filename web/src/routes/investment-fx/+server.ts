import { error, json } from '@sveltejs/kit';
import { investmentFx, MarketRetry } from '$lib/server/market';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Exchange rate unavailable in preview.');
  if ([...url.searchParams.keys()].length) error(400, 'Invalid exchange rate query.');
  try {
    return json(await investmentFx(platform.env.DB, platform.env.TWELVE_DATA_API_KEY),
      { headers: { 'cache-control': 'private, no-store' } });
  } catch (e) {
    if (e instanceof MarketRetry)
      return json({ message: e.message, reason: e.reason, retryAfter: e.retryAfter },
        { status: 429, headers: { 'retry-after': String(e.retryAfter), 'cache-control': 'private, no-store' } });
    throw e;
  }
};
