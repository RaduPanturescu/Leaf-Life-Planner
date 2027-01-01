import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { changeWatchlist, watchlist, watchlistCommand } from '../src/lib/server/watchlist';
import { MarketRetry, stockSearch } from '../src/lib/server/market';
import { GET, POST } from '../src/routes/watchlist/+server';
import { GET as searchRoute } from '../src/routes/stock-search/+server';
import { GET as marketRoute } from '../src/routes/market/+server';

test('watchlist and search: isolation, validation, concurrency and shared provider limits', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of [...readdirSync('migrations').sort().map((f) => 'migrations/' + f), 'scripts/dev.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  const users = await db.prepare('SELECT id FROM users ORDER BY id LIMIT 2').all<{ id: string }>();
  const [a, b] = users.results.map((u) => u.id);
  const sample = { action: 'add' as const, symbol: 'AAPL', exchange: 'XNAS', currency: 'USD', name: 'Apple Inc' };
  assert.equal(watchlistCommand.safeParse({ ...sample, owner: b }).success, false);
  assert.equal(watchlistCommand.safeParse({ ...sample, symbol: 'aapl' }).success, false);
  assert.equal(watchlistCommand.safeParse({ ...sample, name: '  ' }).success, false);
  assert.equal(watchlistCommand.safeParse({ ...sample, name: 'x'.repeat(201) }).success, false);
  assert.equal(watchlistCommand.safeParse({ ...sample, name: 'Bad\nName' }).success, false);
  const trimmed = watchlistCommand.parse({ ...sample, name: ' Apple Inc ' });
  assert.equal(trimmed.action === 'add' ? trimmed.name : null, 'Apple Inc');
  assert.equal(watchlistCommand.safeParse({ action: 'remove', id: 'bad', updatedAt: 'bad' }).success, false);
  const event = (owner: string, request?: Request) => ({
    platform: { env: { DB: db, TWELVE_DATA_API_KEY: 'synthetic-key' } },
    locals: { demo: false, user: { id: owner } }, request
  });
  const post = (body: string, type = 'application/json') => new Request('https://leaf.test/watchlist', {
    method: 'POST', headers: { 'content-type': type }, body
  });
  const createdResponse = await POST(event(a, post(JSON.stringify(sample))) as Parameters<typeof POST>[0]);
  assert.equal(createdResponse.headers.get('cache-control'), 'private, no-store');
  const created = await createdResponse.json() as { watchlist: { id: string; updatedAt: string; symbol: string }[] };
  assert.deepEqual(Object.keys(created.watchlist[0]).sort(), ['currency', 'exchange', 'id', 'name', 'symbol', 'updatedAt']);
  assert.equal((created.watchlist[0] as { name?: string }).name, 'Apple Inc');
  const item = created.watchlist[0];
  assert.equal(item.symbol, 'AAPL');
  assert.deepEqual(await watchlist(db, b), []);
  await assert.rejects(changeWatchlist(db, a, sample), (e: unknown) => (e as { status: number }).status === 409);
  await assert.rejects(changeWatchlist(db, b, { action: 'remove', id: item.id, updatedAt: item.updatedAt }));
  await assert.rejects(changeWatchlist(db, a, { action: 'remove', id: item.id, updatedAt: '2000-01-01T00:00:00.000Z' }));
  const response = await GET(event(a) as Parameters<typeof GET>[0]);
  assert.deepEqual(await response.json(), created);
  await assert.rejects(async () => POST(event(a, post('x', 'text/plain')) as Parameters<typeof POST>[0]),
    (e: unknown) => (e as { status: number }).status === 415);
  await assert.rejects(async () => POST(event(a, post('{')) as Parameters<typeof POST>[0]),
    (e: unknown) => (e as { status: number }).status === 400);
  await assert.rejects(async () => POST(event(a, post(' '.repeat(8193))) as Parameters<typeof POST>[0]),
    (e: unknown) => (e as { status: number }).status === 413);
  await changeWatchlist(db, a, { action: 'remove', id: item.id, updatedAt: item.updatedAt });
  assert.deepEqual(await watchlist(db, a), []);
  await db.batch(Array.from({ length: 200 }, (_, n) =>
    db.prepare('INSERT INTO investment_watchlist VALUES(?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), a, `A${n}`, 'XNAS', 'USD', `Name ${n}`, new Date().toISOString())));
  await assert.rejects(changeWatchlist(db, a, sample), (e: unknown) => (e as { status: number }).status === 409);
  assert.equal((await changeWatchlist(db, b, sample)).length, 1);

  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.pathname, '/symbol_search');
    assert.equal(url.searchParams.get('outputsize'), '20');
    assert.equal(url.searchParams.has('apikey'), false);
    assert.equal(new Headers(init?.headers).get('authorization'), 'apikey synthetic-key');
    return Response.json({ data: [
      { symbol: 'AAPL', exchange: 'NASDAQ', mic_code: 'XNAS', currency: 'USD',
        instrument_type: 'Common Stock', instrument_name: 'Apple Inc' },
      { symbol: 'AAPL', exchange: 'NASDAQ', mic_code: 'XNAS', currency: 'USD',
        instrument_type: 'Common Stock', instrument_name: 'Apple Inc', secret: 'not returned' },
      { symbol: 'AAPLE', exchange: 'OTHER', currency: 'USD', instrument_type: 'ETF', instrument_name: 'Fund' },
      { symbol: 'AAPL', exchange: 'OTHER', currency: 'USD', instrument_type: 'Bond', instrument_name: 'Bond' }
    ] });
  }) as typeof fetch;
  const search = await searchRoute({ ...event(a), url: new URL('https://leaf.test/stock-search?symbol=aapl') } as Parameters<typeof searchRoute>[0]);
  const payload = await search.json();
  assert.deepEqual(payload, { results: [
    { symbol: 'AAPL', exchange: 'XNAS', currency: 'USD', name: 'Apple Inc', type: 'Common Stock' },
    { symbol: 'AAPLE', exchange: 'OTHER', currency: 'USD', name: 'Fund', type: 'ETF' }
  ] });
  assert.deepEqual(await stockSearch(db, 'synthetic-key', 'AAPL'), (payload as { results: unknown }).results);
  assert.equal(calls, 1);
  await db.prepare('INSERT INTO market_cache(key,payload,expires) VALUES(?,?,?)')
    .bind(JSON.stringify(['AAPL', 'XNAS', 'USD']), JSON.stringify({ symbol: 'AAPL' }), Date.now() + 60000).run();
  const quote = await marketRoute({ ...event(a), url: new URL('https://leaf.test/market?symbol=AAPL&exchange=XNAS&currency=USD') } as Parameters<typeof marketRoute>[0]);
  const quoteBody = await quote.json() as { dividendYield: number | null; dividendPercent: number | null; dividendStatus: string };
  assert.equal(quoteBody.dividendYield, null);
  assert.equal(quoteBody.dividendPercent, null);
  assert.equal(quoteBody.dividendStatus, 'unavailable');
  await assert.rejects(async () => searchRoute({ ...event(a), url: new URL('https://leaf.test/stock-search?symbol=AAPL&symbol=MSFT') } as Parameters<typeof searchRoute>[0]),
    (e: unknown) => (e as { status: number }).status === 400);
  await db.prepare('INSERT INTO market_quota(created,credits) VALUES(?,?)').bind(Date.now(), 5).run();
  await assert.rejects(stockSearch(db, 'synthetic-key', 'MSFT'),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'minute_quota');
  assert.equal(calls, 1);
  const limited = await searchRoute({ ...event(a), url: new URL('https://leaf.test/stock-search?symbol=MSFT') } as Parameters<typeof searchRoute>[0]);
  assert.equal(limited.status, 429);
  const limitedBody = await limited.json() as { reason: string; retryAfter: number };
  assert.equal(limitedBody.reason, 'minute_quota');
  assert.equal(limited.headers.get('retry-after'), String(limitedBody.retryAfter));
  await db.prepare('DELETE FROM market_quota').run();
  await db.prepare('INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)')
    .bind(JSON.stringify(['stock-search-v2', 'MSFT']), 'other', Date.now() + 30000).run();
  await assert.rejects(stockSearch(db, 'synthetic-key', 'MSFT'),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'refresh_in_progress');
  assert.equal(calls, 1);
  await db.prepare('DELETE FROM market_locks').run();
  globalThis.fetch = (async () => Response.json({ code: 429, status: 'error' },
    { headers: { 'retry-after': '123' } })) as typeof fetch;
  await assert.rejects(stockSearch(db, 'synthetic-key', 'MSFT'),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'provider_rate_limit' && e.retryAfter === 123);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM market_locks').first<{ n: number }>())?.n, 0);
  await db.prepare('DELETE FROM market_quota').run();
  globalThis.fetch = (async () => new Response('x'.repeat(65537))) as typeof fetch;
  await assert.rejects(stockSearch(db, 'synthetic-key', 'MSFT'),
    (e: unknown) => (e as { status: number }).status === 502);
});
