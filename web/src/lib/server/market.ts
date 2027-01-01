import { error } from '@sveltejs/kit';
import { currency, exchange, symbol } from './investments';
import { watchlistName } from './watchlist';
import { z } from 'zod';

export const marketQuery = z.strictObject({ symbol, exchange, currency });
export type MarketQuery = z.infer<typeof marketQuery>;
type Fx = { eurRate: number; rateAsOf: string; rateFetchedAt: string };
type RetryReason = 'minute_quota' | 'daily_quota' | 'quota_changed' | 'provider_rate_limit' | 'refresh_in_progress';
type StaleReason = RetryReason | 'cache_expired' | 'provider_error' | 'not_configured';
type Market = MarketQuery & {
  resolvedExchange: string; resolvedMic: string | null;
  price: number; asOf: string; asOfSource: 'last_quote_at' | 'timestamp';
  history: { date: string; close: number }[];
  eurRate: number; rateAsOf: string | null; rateFetchedAt: string | null;
  fetchedAt: string; stale: boolean; staleReason: StaleReason | null; retryAfter: number | null;
};
const cacheAge = 5 * 60 * 1000;

export class MarketRetry extends Error {
  constructor(message: string, public retryAfter: number, public reason: RetryReason) { super(message); }
}

const price = (value: unknown) => {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '')
    throw new Error('Invalid price');
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 1e15) throw new Error('Invalid price');
  return n;
};
const timestamp = (value: unknown, now: number) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 ||
      value * 1000 > now + 60_000) throw new Error('Invalid timestamp');
  const d = new Date(value * 1000);
  if (!Number.isFinite(d.getTime())) throw new Error('Invalid timestamp');
  return d.toISOString();
};
const date = (value: unknown, now: number) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid date');
  const ms = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value || ms > now + 86400000)
    throw new Error('Invalid date');
  return value;
};

async function provider(path: string, params: Record<string, string>, key: string, maxBytes?: number) {
  const url = new URL('https://api.twelvedata.com/' + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const response = await fetch(url, {
    headers: { Authorization: `apikey ${key}` }, signal: AbortSignal.timeout(8000)
  });
  const retryHeader = response.headers.get('retry-after');
  const retrySeconds = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) :
    retryHeader ? Math.ceil((Date.parse(retryHeader) - Date.now()) / 1000) : NaN;
  const retryAfter = Number.isFinite(retrySeconds) ? Math.max(1, retrySeconds) : 60;
  if (response.status === 429) throw new MarketRetry('Market provider limit reached.', retryAfter, 'provider_rate_limit');
  if (!response.ok) throw new Error('Provider failed');
  let data: Record<string, unknown>;
  if (maxBytes === undefined) data = await response.json() as Record<string, unknown>;
  else {
    const declared = response.headers.get('content-length');
    if (declared && /^\d+$/.test(declared) && Number(declared) > maxBytes) {
      void response.body?.cancel().catch(() => {});
      throw new Error('Provider response too large');
    }
    if (!response.body) throw new Error('Provider response missing');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new Error('Provider response too large');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as Record<string, unknown>;
  }
  if (data?.code === 429) throw new MarketRetry('Market provider limit reached.', retryAfter, 'provider_rate_limit');
  if (!data || typeof data !== 'object' || data.status === 'error' || 'code' in data)
    throw new Error('Provider failed');
  return data;
}

async function readCache<T>(db: D1Database, key: string) {
  const row = await db.prepare('SELECT payload,expires FROM market_cache WHERE key=?')
    .bind(key).first<{ payload: string; expires: number }>();
  if (!row) return null;
  try { return { data: JSON.parse(row.payload) as T, expires: row.expires }; }
  catch { return null; }
}

async function reserve(db: D1Database, credits: number, now: number) {
  const result = await db.prepare(
    `INSERT INTO market_quota(created,credits) SELECT ?,?
     WHERE (SELECT coalesce(sum(credits),0) FROM market_quota WHERE created>?)<=?
       AND (SELECT coalesce(sum(credits),0) FROM market_quota WHERE created>?)<=?`
  ).bind(now, credits, now - 60000, 6 - credits, now - 86400000, 600 - credits).run();
  if (result.meta.changes) return;
  const rows = await db.prepare('SELECT created,credits FROM market_quota WHERE created>? ORDER BY created')
    .bind(now - 86400000).all<{ created: number; credits: number }>();
  const delay = (window: number, limit: number) => {
    const active = rows.results.filter((r) => r.created > now - window);
    let total = active.reduce((sum, r) => sum + r.credits, 0);
    for (const row of active) {
      if (total + credits <= limit) return 0;
      total -= row.credits;
      if (total + credits <= limit) return row.created + window - now;
    }
    return 0;
  };
  const minuteDelay = delay(60000, 6);
  const dailyDelay = delay(86400000, 600);
  const reason = dailyDelay > 0 ? 'daily_quota' : minuteDelay > 0 ? 'minute_quota' : 'quota_changed';
  throw new MarketRetry('Market data limit reached.', Math.max(1,
    Math.ceil(Math.max(minuteDelay, dailyDelay) / 1000)), reason);
}

const field = (v: unknown) => typeof v === 'string' ? v.trim().toUpperCase() : '';

async function refresh(db: D1Database, query: MarketQuery, apiKey: string): Promise<Market> {
  const now = Date.now();
  const fxKey = JSON.stringify(['fx', query.currency, 'EUR']);
  const cachedFx = query.currency === 'EUR' ? null : await readCache<Fx>(db, fxKey);
  const freshFx = cachedFx && cachedFx.expires > now ? cachedFx.data : null;
  await reserve(db, query.currency === 'EUR' || freshFx ? 2 : 3, now);
  const params: Record<string, string> = { symbol: query.symbol };
  if (query.exchange) {
    if (/^X[A-Z0-9]{3}$/.test(query.exchange)) params.mic_code = query.exchange;
    else params.exchange = query.exchange;
  }
  const fxRequest = query.currency === 'EUR' || freshFx ? Promise.resolve(null) :
    provider('exchange_rate', { symbol: query.currency + '/EUR' }, apiKey);
  const [quoteResult, dailyResult, fxResult] = await Promise.allSettled([
    provider('quote', params, apiKey),
    provider('time_series', { ...params, interval: '1day', outputsize: '400' }, apiKey),
    fxRequest
  ]);
  if (quoteResult.status === 'rejected') throw quoteResult.reason;
  if (dailyResult.status === 'rejected') throw dailyResult.reason;
  const quote = quoteResult.value, daily = dailyResult.value;
  const meta = daily.meta as Record<string, unknown> | undefined;
  const qe = field(quote.exchange), qm = field(quote.mic_code);
  const de = field(meta?.exchange), dm = field(meta?.mic_code);
  if (quote.symbol !== query.symbol || quote.currency !== query.currency ||
      !meta || meta.symbol !== query.symbol || meta.currency !== query.currency ||
      !(qe && de && qe === de || qm && dm && qm === dm) ||
      (qe && de && qe !== de) || (qm && dm && qm !== dm) ||
      (query.exchange && query.exchange !== qe && query.exchange !== qm) ||
      !Array.isArray(daily.values) || daily.values.length === 0 || daily.values.length > 400)
    throw new Error('Provider instrument mismatch');
  const history = daily.values.map((row: unknown) => {
    if (!row || typeof row !== 'object') throw new Error('Invalid history');
    const r = row as Record<string, unknown>;
    return { date: date(r.datetime, now), close: price(r.close) };
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (new Set(history.map((h) => h.date)).size !== history.length) throw new Error('Invalid history');
  const asOfSource = quote.last_quote_at == null ? 'timestamp' : 'last_quote_at';
  const asOf = timestamp(quote[asOfSource], now);
  let fx = freshFx;
  let retryAfter: number | null = null;
  let staleReason: StaleReason | null = null;
  if (query.currency !== 'EUR' && !fx) {
    if (fxResult.status === 'rejected') {
      if (!cachedFx) throw fxResult.reason;
      fx = cachedFx.data;
      retryAfter = fxResult.reason instanceof MarketRetry ? fxResult.reason.retryAfter : 60;
      staleReason = fxResult.reason instanceof MarketRetry ? fxResult.reason.reason : 'provider_error';
    } else {
      const data = fxResult.value;
      if (!data || data.symbol !== query.currency + '/EUR') throw new Error('Provider FX mismatch');
      fx = { eurRate: price(data.rate), rateAsOf: timestamp(data.timestamp, Date.now()),
        rateFetchedAt: new Date().toISOString() };
      await db.prepare('INSERT OR REPLACE INTO market_cache(key,payload,expires) VALUES(?,?,?)')
        .bind(fxKey, JSON.stringify(fx), Date.parse(fx.rateFetchedAt) + cacheAge).run();
    }
  }
  return {
    ...query, resolvedExchange: qe || de, resolvedMic: qm || dm || null,
    price: price(quote.close), asOf, asOfSource, history,
    eurRate: fx?.eurRate ?? 1, rateAsOf: fx?.rateAsOf ?? null,
    rateFetchedAt: fx?.rateFetchedAt ?? null, fetchedAt: new Date().toISOString(),
    stale: staleReason !== null, staleReason, retryAfter
  };
}

export async function market(db: D1Database, apiKey: string | undefined, query: MarketQuery,
  forceRefresh = false): Promise<Market> {
  const now = Date.now();
  const key = JSON.stringify([query.symbol, query.exchange, query.currency]);
  const cached = await readCache<Market>(db, key);
  if (cached && cached.expires > now) return { ...cached.data, stale: false, staleReason: null, retryAfter: null };
  const stale = (staleReason: StaleReason, retryAfter: number | null) => cached ?
    { ...cached.data, stale: true, staleReason, retryAfter } : null;
  if (!apiKey) {
    const previous = stale('not_configured', null);
    if (previous) return previous;
    error(503, 'Market data is not configured.');
  }
  if (!forceRefresh && cached) return stale('cache_expired', 0)!;
  const token = crypto.randomUUID();
  const lock = await db.prepare(
    `INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)
     ON CONFLICT(key) DO UPDATE SET token=excluded.token,expires=excluded.expires
     WHERE market_locks.expires<?`
  ).bind(key, token, now + 30000, now).run();
  if (!lock.meta.changes) {
    const previous = stale('refresh_in_progress', 2);
    if (previous) return previous;
    throw new MarketRetry('Market data refresh is in progress.', 2, 'refresh_in_progress');
  }
  try {
    try {
      const latest = await readCache<Market>(db, key);
      if (latest && latest.expires > Date.now())
        return { ...latest.data, stale: false, staleReason: null, retryAfter: null };
      const data = await refresh(db, query, apiKey);
      const expires = data.stale ? Date.now() : Math.min(Date.parse(data.fetchedAt) + cacheAge,
        data.rateFetchedAt ? Date.parse(data.rateFetchedAt) + cacheAge : Infinity);
      await db.batch([
        db.prepare('DELETE FROM market_locks WHERE expires<?').bind(now),
        db.prepare('DELETE FROM market_quota WHERE created<=?').bind(now - 86400000),
        db.prepare('INSERT OR REPLACE INTO market_cache(key,payload,expires) VALUES(?,?,?)')
          .bind(key, JSON.stringify(data), expires)
      ]);
      return data;
    } catch (e) {
      const wait = e instanceof MarketRetry ? e.retryAfter : 60;
      const previous = stale(e instanceof MarketRetry ? e.reason : 'provider_error', wait);
      if (previous) return previous;
      if (e instanceof MarketRetry) throw e;
      error(502, 'Market data unavailable or does not match the requested instrument.');
    }
  } finally {
    await db.prepare('DELETE FROM market_locks WHERE key=? AND token=?').bind(key, token).run();
  }
}

type InvestmentFx = {
  usdEur: number; asOf: string; fetchedAt: string; stale: boolean; retryAfter: number | null;
};

export async function nyseMarketOpen(db: D1Database, apiKey: string): Promise<boolean> {
  await reserve(db, 1, Date.now());
  try {
    const data = await provider('market_state', { code: 'XNYS' }, apiKey, 65536);
    if (!Array.isArray(data) || data.length !== 1 || !data[0] ||
        typeof data[0] !== 'object' || data[0].code !== 'XNYS' ||
        typeof data[0].is_market_open !== 'boolean')
      throw new Error('Invalid market state');
    return data[0].is_market_open;
  } catch (e) {
    if (e instanceof MarketRetry) throw e;
    error(502, 'NYSE market state unavailable.');
  }
}

function validFx(value: Fx | undefined, now: number): value is Fx {
  if (!value || typeof value.eurRate !== 'number' || !Number.isFinite(value.eurRate) ||
      value.eurRate <= 0 || value.eurRate > 1e15) return false;
  for (const date of [value.rateAsOf, value.rateFetchedAt]) {
    if (typeof date !== 'string') return false;
    const time = Date.parse(date);
    if (!Number.isFinite(time) || time <= 0 || time > now + 60000) return false;
  }
  return true;
}

export async function investmentFx(db: D1Database, apiKey: string | undefined): Promise<InvestmentFx> {
  const key = JSON.stringify(['fx', 'USD', 'EUR']);
  const now = Date.now();
  const read = async () => {
    const cached = await readCache<Fx>(db, key);
    return cached && validFx(cached.data, Date.now()) ? cached : null;
  };
  const present = (fx: Fx, stale: boolean, retryAfter: number | null): InvestmentFx => ({
    usdEur: fx.eurRate, asOf: fx.rateAsOf, fetchedAt: fx.rateFetchedAt, stale, retryAfter
  });
  const fresh = (cached: { data: Fx; expires: number } | null) =>
    cached && cached.expires > Date.now() && Date.parse(cached.data.rateFetchedAt) + cacheAge > Date.now();
  const cached = await read();
  if (fresh(cached)) return present(cached!.data, false, null);
  if (!apiKey) {
    if (cached) return present(cached.data, true, null);
    error(503, 'Market data is not configured.');
  }
  const token = crypto.randomUUID();
  const lock = await db.prepare(
    `INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)
     ON CONFLICT(key) DO UPDATE SET token=excluded.token,expires=excluded.expires
     WHERE market_locks.expires<?`
  ).bind(key, token, now + 30000, now).run();
  if (!lock.meta.changes) {
    if (cached) return present(cached.data, true, 2);
    throw new MarketRetry('Exchange rate refresh is in progress.', 2, 'refresh_in_progress');
  }
  try {
    const latest = await read();
    if (fresh(latest)) return present(latest!.data, false, null);
    try {
      await reserve(db, 1, Date.now());
      const data = await provider('exchange_rate', { symbol: 'USD/EUR' }, apiKey, 65536);
      if (data.symbol !== 'USD/EUR') throw new Error('Provider FX mismatch');
      const fx: Fx = { eurRate: price(data.rate), rateAsOf: timestamp(data.timestamp, Date.now()),
        rateFetchedAt: new Date().toISOString() };
      await db.batch([
        db.prepare('DELETE FROM market_quota WHERE created<=?').bind(now - 86400000),
        db.prepare('INSERT OR REPLACE INTO market_cache(key,payload,expires) VALUES(?,?,?)')
          .bind(key, JSON.stringify(fx), Date.parse(fx.rateFetchedAt) + cacheAge)
      ]);
      return present(fx, false, null);
    } catch (e) {
      const previous = latest ?? cached;
      if (previous) return present(previous.data, true, e instanceof MarketRetry ? e.retryAfter : 60);
      if (e instanceof MarketRetry) throw e;
      error(502, 'Exchange rate unavailable or does not match USD/EUR.');
    }
  } finally {
    await db.prepare('DELETE FROM market_locks WHERE key=? AND token=?').bind(key, token).run();
  }
}

type StockSearchResult = {
  symbol: string; exchange: string; currency: string; name: string;
  type: string;
};

export async function stockSearch(db: D1Database, apiKey: string | undefined, query: string): Promise<StockSearchResult[]> {
  const key = JSON.stringify(['stock-search-v2', query]);
  const cached = await readCache<StockSearchResult[]>(db, key);
  if (cached && cached.expires > Date.now()) return cached.data;
  if (!apiKey) error(503, 'Market data is not configured.');
  const now = Date.now(), token = crypto.randomUUID();
  const lock = await db.prepare(
    `INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)
     ON CONFLICT(key) DO UPDATE SET token=excluded.token,expires=excluded.expires
     WHERE market_locks.expires<?`
  ).bind(key, token, now + 30000, now).run();
  if (!lock.meta.changes) throw new MarketRetry('Stock search is in progress.', 2, 'refresh_in_progress');
  try {
    const latest = await readCache<StockSearchResult[]>(db, key);
    if (latest && latest.expires > Date.now()) return latest.data;
    await reserve(db, 1, Date.now());
    let data: Record<string, unknown>;
    try { data = await provider('symbol_search', { symbol: query, outputsize: '20' }, apiKey, 65536); }
    catch (e) {
      if (e instanceof MarketRetry) throw e;
      error(502, 'Stock search unavailable.');
    }
    if (!Array.isArray(data.data) || data.data.length > 20) error(502, 'Stock search unavailable.');
    const types = new Set(['Common Stock', 'Preferred Stock', 'American Depositary Receipt',
      'Depositary Receipt', 'Global Depositary Receipt', 'ETF']);
    const seen = new Set<string>();
    const results: StockSearchResult[] = [];
    for (const item of data.data) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const ticker = field(row.symbol), mic = field(row.mic_code), venue = field(row.exchange);
      const selectedExchange = /^X[A-Z0-9]{3}$/.test(mic) ? mic : venue;
      const unit = field(row.currency);
      const name = typeof row.instrument_name === 'string' ? row.instrument_name.trim() : '';
      if (!symbol.safeParse(ticker).success || !ticker.startsWith(query) ||
          !selectedExchange || !exchange.safeParse(selectedExchange).success ||
          !currency.safeParse(unit).success || !watchlistName.safeParse(name).success ||
          typeof row.instrument_type !== 'string' || !types.has(row.instrument_type)) continue;
      const identity = JSON.stringify([ticker, selectedExchange, unit]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      results.push({ symbol: ticker, exchange: selectedExchange, currency: unit, name, type: row.instrument_type });
    }
    await db.batch([
      db.prepare(`DELETE FROM market_cache WHERE key LIKE '["stock-search%' AND expires<?`).bind(now),
      db.prepare('DELETE FROM market_quota WHERE created<=?').bind(now - 86400000),
      db.prepare('INSERT OR REPLACE INTO market_cache(key,payload,expires) VALUES(?,?,?)')
        .bind(key, JSON.stringify(results), Date.now() + 60 * 60 * 1000)
    ]);
    return results;
  } finally {
    await db.prepare('DELETE FROM market_locks WHERE key=? AND token=?').bind(key, token).run();
  }
}
