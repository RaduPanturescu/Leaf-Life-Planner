type Holding = {
  id: string; symbol: string; exchange: string; currency: string; shares: number; average_price: number; updated_at: string;
};
type Cache = { key: string; payload: string; expires: number };
type Point = {
  date: string; eur: number; usd: number; observedAt: string;
  oldestFetchedAt: string | null; oldestMarketAsOf: string | null;
};

const maxCacheAge = 3 * 60 * 60 * 1000;
export const historyNote = 'Values are observations made on request, not daily closing prices. Previously validated quote and FX cache entries fetched within 3 hours are accepted even after the market endpoint’s 5-minute TTL; provider timestamps can be older, for example when markets are closed. Each point reports its observation time and oldest fetch and provider timestamps (null for an empty portfolio). No scheduler or backfill; days without observations are gaps. The latest successful observation replaces an earlier one on the same day.';

export function validObservationDate(date: unknown, now = Date.now()): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const day = Date.parse(date + 'T00:00:00.000Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return false;
  const today = Math.floor(now / 86400000) * 86400000;
  return Math.abs(day - today) <= 86400000;
}

export async function investmentHistory(db: D1Database, owner: string): Promise<Point[]> {
  const rows = await db.prepare(
    `SELECT date,eur,usd,observed_at AS observedAt,oldest_fetched_at AS oldestFetchedAt,
     oldest_market_as_of AS oldestMarketAsOf FROM investment_history WHERE owner=? ORDER BY date`
  ).bind(owner).all<Point>();
  return rows.results;
}

const number = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e15;
const time = (v: unknown, now: number, fresh = false) => {
  if (typeof v !== 'string') return false;
  const ms = Date.parse(v);
  return Number.isFinite(ms) && ms > 0 && ms <= now + 60000 && (!fresh || ms > now - maxCacheAge);
};

function data(row: Cache | undefined): Record<string, unknown> | null {
  if (!row || !Number.isFinite(row.expires) || row.expires <= 0) return null;
  try {
    const value: unknown = JSON.parse(row.payload);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const result = value as Record<string, unknown>;
    if (result.status === 'error' || 'code' in result || result.stale === true ||
        (result.staleReason != null)) return null;
    return result;
  } catch { return null; }
}

export async function observeInvestmentHistory(db: D1Database, owner: string, date: string) {
  if (!validObservationDate(date)) return { status: 'invalid_date' as const };
  const now = Date.now();
  const holdings = (await db.prepare(
    'SELECT id,symbol,exchange,currency,shares,average_price,updated_at FROM investment_holdings WHERE owner=?'
  ).bind(owner).all<Holding>()).results;
  const keys = new Set<string>();
  for (const h of holdings) {
    keys.add(JSON.stringify([h.symbol, h.exchange, h.currency]));
    if (h.currency !== 'EUR') keys.add(JSON.stringify(['fx', h.currency, 'EUR']));
  }
  if (holdings.length) keys.add(JSON.stringify(['fx', 'USD', 'EUR']));
  const cache = (await db.prepare(
    `SELECT key,expires,CASE WHEN json_valid(payload) THEN
       CASE WHEN json_type(payload)='object' THEN (
         SELECT json_group_object(part.key, json(
           CASE WHEN part.key='code' THEN 'null'
                WHEN part.type IN ('object','array') THEN
                  CASE WHEN part.key='staleReason' THEN '"invalid"' ELSE 'null' END
                ELSE market_cache.payload -> ('$.' || part.key) END
         ))
         FROM json_each(market_cache.payload) part
         WHERE part.key IN ('code','status','stale','staleReason','symbol','exchange','currency',
                            'price','fetchedAt','asOf','eurRate','rateAsOf','rateFetchedAt')
       ) ELSE '{}' END
     ELSE '{}' END AS payload
     FROM market_cache WHERE key IN (SELECT value FROM json_each(?))`
  ).bind(JSON.stringify([...keys])).all<Cache>()).results;
  if (cache.length !== keys.size) return { status: 'unavailable' as const, reason: 'missing_cache' as const };
  const lookup = new Map(cache.map((row) => [row.key, row]));
  const snapshots = new Map<string, { key: string; expires: number; fields: Record<string, unknown> }>();
  const remember = (row: Cache, value: Record<string, unknown>, fields: string[]) => {
    let snapshot = snapshots.get(row.key);
    if (!snapshot) {
      snapshot = { key: row.key, expires: row.expires, fields: {} };
      snapshots.set(row.key, snapshot);
    }
    for (const field of fields) snapshot.fields[field] = value[field];
  };
  let freshnessDeadline = Number.MAX_SAFE_INTEGER;
  let oldestFetched = Infinity;
  let oldestMarketAsOf = Infinity;
  const recordTimes = (fetched: unknown, asOf: unknown) => {
    const fetchTime = Date.parse(fetched as string);
    freshnessDeadline = Math.min(freshnessDeadline, fetchTime + maxCacheAge);
    oldestFetched = Math.min(oldestFetched, fetchTime);
    oldestMarketAsOf = Math.min(oldestMarketAsOf, Date.parse(asOf as string));
  };
  const fx = (currency: string) => {
    if (currency === 'EUR') return 1;
    const row = lookup.get(JSON.stringify(['fx', currency, 'EUR']));
    const value = data(row);
    if (!value || !number(value.eurRate) || !time(value.rateAsOf, now) ||
        !time(value.rateFetchedAt, now, true) ||
        !row || row.expires <= Date.parse(value.rateFetchedAt as string)) return null;
    remember(row, value, ['eurRate', 'rateAsOf', 'rateFetchedAt']);
    recordTimes(value.rateFetchedAt, value.rateAsOf);
    return value.eurRate;
  };
  const usdRate = holdings.length ? fx('USD') : 1;
  if (usdRate === null) return { status: 'unavailable' as const, reason: 'invalid_or_stale_fx' as const };
  let eur = 0;
  for (const h of holdings) {
    const row = lookup.get(JSON.stringify([h.symbol, h.exchange, h.currency]));
    const quote = data(row);
    const rate = fx(h.currency);
    if (!quote || quote.symbol !== h.symbol || quote.exchange !== h.exchange || quote.currency !== h.currency ||
        quote.stale !== false || quote.staleReason !== null || !number(quote.price) ||
        !time(quote.fetchedAt, now, true) || !time(quote.asOf, now) || !row ||
        row.expires <= Date.parse(quote.fetchedAt as string) ||
        !number(h.shares))
      return { status: 'unavailable' as const, reason: 'invalid_or_stale_quote' as const };
    if (rate === null) return { status: 'unavailable' as const, reason: 'invalid_or_stale_fx' as const };
    remember(row, quote, ['symbol', 'exchange', 'currency', 'price', 'fetchedAt', 'asOf', 'stale', 'staleReason']);
    recordTimes(quote.fetchedAt, quote.asOf);
    eur += h.shares * quote.price * rate;
  }
  const usd = eur / usdRate;
  if (!Number.isFinite(eur) || !Number.isFinite(usd))
    return { status: 'unavailable' as const, reason: 'invalid_value' as const };

  // Compare only valuation inputs, not potentially huge quote histories. Guard JSON
  // parsing and duplicate keys so SQLite and JSON.parse cannot disagree about inputs.
  const result = await db.prepare(`
    INSERT INTO investment_history(owner,date,eur,usd,observed_at,oldest_fetched_at,oldest_market_as_of)
    SELECT ?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),?,?
    WHERE (SELECT count(*) FROM investment_holdings WHERE owner=?) = json_array_length(?)
      AND ? > (julianday('now') - 2440587.5) * 86400000
      AND NOT EXISTS (
        SELECT 1 FROM json_each(?) j
        WHERE NOT EXISTS (
          SELECT 1 FROM investment_holdings h WHERE h.owner=?
            AND h.id=json_extract(j.value,'$.id') AND h.symbol=json_extract(j.value,'$.symbol')
            AND h.exchange=json_extract(j.value,'$.exchange') AND h.currency=json_extract(j.value,'$.currency')
            AND h.shares=json_extract(j.value,'$.shares') AND h.average_price=json_extract(j.value,'$.average_price')
            AND h.updated_at=json_extract(j.value,'$.updated_at')
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM json_each(?) j
        WHERE NOT EXISTS (
          SELECT 1 FROM market_cache c WHERE c.key=json_extract(j.value,'$.key')
            AND c.expires=json_extract(j.value,'$.expires')
            AND CASE WHEN json_valid(c.payload) THEN
              json_type(c.payload)='object'
              AND json_type(c.payload,'$.code') IS NULL
              AND NOT (json_type(c.payload,'$.status') IS 'text'
                       AND json_extract(c.payload,'$.status')='error')
              AND json_type(c.payload,'$.stale') IS NOT 'true'
              AND (json_type(c.payload,'$.staleReason') IS NULL
                   OR json_type(c.payload,'$.staleReason')='null')
              AND NOT EXISTS (
                SELECT 1 FROM json_each(c.payload)
                WHERE key IN ('code','status','stale','staleReason','symbol','exchange','currency',
                              'price','fetchedAt','asOf','eurRate','rateAsOf','rateFetchedAt')
                GROUP BY key HAVING count(*) > 1
              )
              AND NOT EXISTS (
                SELECT 1 FROM json_each(j.value,'$.fields') f
                WHERE NOT COALESCE((
                  (json_type(c.payload,'$.' || f.key)=f.type
                   OR (json_type(c.payload,'$.' || f.key) IN ('integer','real')
                       AND f.type IN ('integer','real')))
                  AND json_extract(c.payload,'$.' || f.key) IS f.value
                ), 0)
              )
            ELSE 0 END
        )
      )
    ON CONFLICT(owner,date) DO UPDATE SET eur=excluded.eur,usd=excluded.usd,observed_at=excluded.observed_at,
      oldest_fetched_at=excluded.oldest_fetched_at,oldest_market_as_of=excluded.oldest_market_as_of
  `).bind(owner, date, eur, usd,
    Number.isFinite(oldestFetched) ? new Date(oldestFetched).toISOString() : null,
    Number.isFinite(oldestMarketAsOf) ? new Date(oldestMarketAsOf).toISOString() : null,
    owner, JSON.stringify(holdings),
    freshnessDeadline, JSON.stringify(holdings), owner, JSON.stringify([...snapshots.values()])).run();
  return result.meta.changes ? { status: 'recorded' as const } : { status: 'conflict' as const };
}
