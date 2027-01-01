import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { investmentHistory, observeInvestmentHistory, validObservationDate } from '../src/lib/server/investment-history';
import { GET, POST } from '../src/routes/investment-history/+server';

test('history records only owned, complete, fresh observations and atomically rejects changes', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const name of ['0001_leaf.sql', '0006_investments.sql', '0007_unique_holdings.sql', '0010_investment_history.sql']) {
    const sql = readFileSync('migrations/' + name, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO users(id,email) VALUES('a','a@example.test'),('b','b@example.test')").run();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error('Unexpected provider request'); }) as typeof fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const today = new Date().toISOString().slice(0, 10);
  const day = (offset: number) => new Date(Date.parse(today + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
  assert.equal(validObservationDate(day(-1)), true);
  assert.equal(validObservationDate(day(1)), true);
  assert.equal(validObservationDate(day(-2)), false);
  assert.equal(validObservationDate('2026-02-30'), false);

  assert.deepEqual(await investmentHistory(db, 'a'), []);
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'recorded');
  const emptyPoint = (await investmentHistory(db, 'a'))[0];
  assert.deepEqual({ ...emptyPoint, observedAt: '<time>' },
    { date: today, eur: 0, usd: 0, observedAt: '<time>', oldestFetchedAt: null, oldestMarketAsOf: null });
  assert.ok(Number.isFinite(Date.parse(emptyPoint.observedAt)));
  assert.deepEqual(await investmentHistory(db, 'b'), []);
  await db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
    .bind('one', 'a', 'ABC', 'XNAS', 2, 1, 'USD', 'v1').run();
  await db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
    .bind('two', 'a', 'XYZ', '', 3, 1, 'GBP', 'v1').run();
  const quoteKey = (s: string, e: string, c: string) => JSON.stringify([s, e, c]);
  const fxKey = (c: string) => JSON.stringify(['fx', c, 'EUR']);
  const stamp = () => new Date().toISOString();
  const quote = (symbol: string, exchange: string, currency: string, price: number) => ({
    symbol, exchange, currency, price, asOf: stamp(), fetchedAt: stamp(), stale: false, staleReason: null
  });
  const fx = (eurRate: number) => ({ eurRate, rateAsOf: stamp(), rateFetchedAt: stamp() });
  const put = async (key: string, payload: unknown, expires = Date.now() + 240000) =>
    db.prepare('INSERT OR REPLACE INTO market_cache VALUES(?,?,?)').bind(key, JSON.stringify(payload), expires).run();
  const usdQuote = quoteKey('ABC', 'XNAS', 'USD');
  const gbpQuote = quoteKey('XYZ', '', 'GBP');
  const fixture = async () => {
    await put(usdQuote, quote('ABC', 'XNAS', 'USD', 100));
    await put(gbpQuote, quote('XYZ', '', 'GBP', 10));
    await put(fxKey('USD'), fx(0.9));
    await put(fxKey('GBP'), fx(1.2));
  };
  assert.deepEqual(await observeInvestmentHistory(db, 'a', today), { status: 'unavailable', reason: 'missing_cache' });
  assert.equal((await investmentHistory(db, 'a'))[0].eur, 0);
  await fixture();
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'recorded');
  await put(usdQuote, { ...quote('ABC', 'XNAS', 'USD', 100), status: { message: 'ok' } });
  await put(fxKey('USD'), { ...fx(0.9), status: {}, stale: [], staleReason: null });
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'recorded');
  const missingReason = quote('ABC', 'XNAS', 'USD', 100) as Partial<ReturnType<typeof quote>>;
  delete missingReason.staleReason;
  await put(usdQuote, missingReason);
  assert.deepEqual(await observeInvestmentHistory(db, 'a', today), { status: 'unavailable', reason: 'invalid_or_stale_quote' });
  await fixture();
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'recorded');
  const point = (await investmentHistory(db, 'a'))[0];
  assert.equal(point.eur, 216);
  assert.equal(point.usd, 240);
  assert.equal((await observeInvestmentHistory(db, 'a', day(-1))).status, 'recorded');
  assert.deepEqual((await investmentHistory(db, 'a')).map((p) => p.date), [day(-1), today]);
  assert.deepEqual(await investmentHistory(db, 'b'), []);

  await put(usdQuote, { ...quote('ABC', 'XNAS', 'GBP', 100) });
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'unavailable');
  await put(usdQuote, { ...quote('ABC', 'XNAS', 'USD', 100), status: 'error' });
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'unavailable');
  await put(usdQuote, { ...quote('ABC', 'XNAS', 'USD', 100), stale: true, staleReason: 'provider_error' });
  assert.equal((await observeInvestmentHistory(db, 'a', today)).status, 'unavailable');
  await put(usdQuote, quote('ABC', 'XNAS', 'USD', 100), Date.now() - 1);
  assert.deepEqual(await observeInvestmentHistory(db, 'a', today), { status: 'unavailable', reason: 'invalid_or_stale_quote' });
  await fixture();
  await put(fxKey('USD'), fx(0.9), Date.now() - 1);
  assert.deepEqual(await observeInvestmentHistory(db, 'a', today), { status: 'unavailable', reason: 'invalid_or_stale_fx' });
  await fixture();
  await put(fxKey('GBP'), { ...fx(1.2), rateFetchedAt: new Date(Date.now() - 4 * 3600000).toISOString() });
  assert.deepEqual(await observeInvestmentHistory(db, 'a', today), { status: 'unavailable', reason: 'invalid_or_stale_fx' });
  assert.deepEqual((await investmentHistory(db, 'a'))[1], point);

  // Inject a change immediately before the conditional INSERT runs.
  const race = (change: () => Promise<unknown>) => ({
    prepare(sql: string) {
      const statement = db.prepare(sql);
      if (!sql.includes('INSERT INTO investment_history')) return statement;
      return { bind(...args: unknown[]) {
        const bound = statement.bind(...args);
        return { async run() { await change(); return bound.run(); } };
      } };
    }
  } as unknown as D1Database);
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare("UPDATE investment_holdings SET shares=4 WHERE id='one'").run()), 'a', today)).status, 'conflict');
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare("UPDATE investment_holdings SET average_price=2 WHERE id='one'").run()), 'a', today)).status, 'conflict');
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare("INSERT INTO investment_holdings VALUES('three','a','NEW','',1,1,'EUR','v1')").run()), 'a', today)).status, 'conflict');
  await db.prepare("DELETE FROM investment_holdings WHERE id='three'").run();
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() => put(fxKey('USD'), fx(0.8))), 'a', today)).status, 'conflict');
  const mutations: [string, string, string][] = [
    ['quote price', usdQuote, "json_set(payload,'$.price',101)"],
    ['quote identifier', usdQuote, "json_set(payload,'$.symbol','OTHER')"],
    ['quote exchange', usdQuote, "json_set(payload,'$.exchange','OTHER')"],
    ['quote currency', usdQuote, "json_set(payload,'$.currency','EUR')"],
    ['quote stale', usdQuote, "json_set(payload,'$.stale',json('true'))"],
    ['quote stale reason', usdQuote, "json_set(payload,'$.staleReason','expired')"],
    ['quote error', usdQuote, "json_set(payload,'$.status','error')"],
    ['quote code', usdQuote, "json_set(payload,'$.code',null)"],
    ['quote fetch time', usdQuote, "json_set(payload,'$.fetchedAt',strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 minute'))"],
    ['quote market time', usdQuote, "json_set(payload,'$.asOf','2020-01-01T00:00:00Z')"],
    ['missing quote price', usdQuote, "json_remove(payload,'$.price')"],
    ['malformed quote', usdQuote, "'{'"],
    ['duplicate quote price', usdQuote, "substr(payload,1,length(payload)-1) || ',\"price\":999}'"],
    ['FX rate', fxKey('USD'), "json_set(payload,'$.eurRate',0.8)"],
    ['FX fetch time', fxKey('USD'), "json_set(payload,'$.rateFetchedAt',strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 minute'))"],
    ['FX market time', fxKey('USD'), "json_set(payload,'$.rateAsOf','2020-01-01T00:00:00Z')"],
    ['FX stale', fxKey('USD'), "json_set(payload,'$.stale',json('true'))"],
    ['FX stale reason', fxKey('USD'), "json_set(payload,'$.staleReason','expired')"],
    ['FX error', fxKey('USD'), "json_set(payload,'$.status','error')"],
    ['FX code', fxKey('USD'), "json_set(payload,'$.code',null)"],
    ['missing FX rate', fxKey('USD'), "json_remove(payload,'$.eurRate')"],
    ['malformed FX', fxKey('USD'), "'['"],
    ['duplicate FX rate', fxKey('USD'), "substr(payload,1,length(payload)-1) || ',\"eurRate\":0.8}'"]
  ];
  for (const [label, key, expression] of mutations) {
    await fixture();
    const result = await observeInvestmentHistory(race(() =>
      db.prepare(`UPDATE market_cache SET payload=${expression} WHERE key=?`).bind(key).run()), 'a', today);
    assert.equal(result.status, 'conflict', label);
  }
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare('DELETE FROM market_cache WHERE key=?').bind(usdQuote).run()), 'a', today)).status, 'conflict');
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare('DELETE FROM market_cache WHERE key=?').bind(fxKey('USD')).run()), 'a', today)).status, 'conflict');
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare('UPDATE market_cache SET expires=expires+1 WHERE key=?').bind(fxKey('USD')).run()),
  'a', today)).status, 'conflict');
  assert.deepEqual((await investmentHistory(db, 'a'))[1], point);
  await fixture();
  assert.equal((await observeInvestmentHistory(race(() =>
    db.prepare("UPDATE market_cache SET payload=json_set(payload,'$.history',json('[1,2,3]')) WHERE key=?")
      .bind(usdQuote).run()), 'a', day(1))).status, 'recorded');

  const event = (owner: string, request?: Request) => ({
    platform: { env: { DB: db } }, locals: { demo: false, user: { id: owner } }, request
  });

  const get = await GET(event('b') as Parameters<typeof GET>[0]);
  assert.deepEqual(((await get.json()) as { points: unknown[] }).points, []);
  assert.equal(get.headers.get('cache-control'), 'private, no-store');
  const req = (body: object) => new Request('https://leaf.test/investment-history', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const post = await POST(event('b', req({ date: today })) as Parameters<typeof POST>[0]);
  assert.equal(post.status, 200);
  const empty = ((await post.json()) as { points: typeof emptyPoint[] }).points[0];
  assert.deepEqual({ ...empty, observedAt: '<time>' },
    { date: today, eur: 0, usd: 0, observedAt: '<time>', oldestFetchedAt: null, oldestMarketAsOf: null });
  await assert.rejects(async () => POST(event('b', req({ date: today, shares: 12 })) as Parameters<typeof POST>[0]),
    (e: unknown) => (e as { status: number }).status === 400);
  await assert.rejects(async () => POST(event('b', req({ date: day(-2) })) as Parameters<typeof POST>[0]),
    (e: unknown) => (e as { status: number }).status === 400);
  await db.prepare('DELETE FROM market_cache').run();
  const failed = await POST(event('a', req({ date: today })) as Parameters<typeof POST>[0]);
  assert.equal(failed.status, 503);
  const body = await failed.json() as { reason: string; points: unknown[]; note: string };
  assert.equal(body.reason, 'missing_cache');
  assert.deepEqual(body.points[1], point);
  assert.match(body.note, /gaps/);

  // Two credits per quote and six credits per minute make a five-minute
  // provider TTL too short for this 40-position portfolio.
  const base = Date.now() - 110 * 60000;
  const providerAsOf = new Date(base - 2 * 86400000).toISOString();
  for (let i = 0; i < 40; i++) {
    const symbol = `P${i}`;
    const fetched = new Date(base + i * 120000).toISOString();
    await db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
      .bind(`large${i}`, 'b', symbol, '', 1, 0, 'USD', 'v1').run();
    await put(quoteKey(symbol, '', 'USD'),
      { ...quote(symbol, '', 'USD', 10), fetchedAt: fetched, asOf: providerAsOf },
      Date.parse(fetched) + 300000);
  }
  const fxFetched = new Date(base + 1000).toISOString();
  await put(fxKey('USD'), { ...fx(0.9), rateFetchedAt: fxFetched, rateAsOf: providerAsOf },
    Date.parse(fxFetched) + 300000);
  assert.equal((await observeInvestmentHistory(db, 'b', today)).status, 'recorded');
  const large = (await investmentHistory(db, 'b'))[0];
  assert.equal(large.eur, 360);
  assert.equal(large.usd, 400);
  assert.equal(large.oldestFetchedAt, new Date(base).toISOString());
  assert.equal(large.oldestMarketAsOf, providerAsOf);
  assert.ok(Date.parse(large.observedAt) >= base);
  assert.match(body.note, /within 3 hours/);

  // Both quotes and FX must stay within the bound, and failures leave history intact.
  await db.prepare('DELETE FROM market_cache WHERE key=?').bind(quoteKey('P39', '', 'USD')).run();
  assert.deepEqual(await observeInvestmentHistory(db, 'b', today), { status: 'unavailable', reason: 'missing_cache' });
  const lastFetched = new Date(base + 39 * 120000).toISOString();
  await put(quoteKey('P39', '', 'USD'),
    { ...quote('P39', '', 'USD', 10), fetchedAt: lastFetched, asOf: providerAsOf }, Date.parse(lastFetched) + 300000);
  const nearBoundary = new Date(Date.now() - 3 * 3600000 + 3000).toISOString();
  await put(quoteKey('P0', '', 'USD'),
    { ...quote('P0', '', 'USD', 10), fetchedAt: nearBoundary }, Date.parse(nearBoundary) + 300000);
  assert.equal((await observeInvestmentHistory(race(() => new Promise((resolve) => setTimeout(resolve, 3500))),
    'b', today)).status, 'conflict');
  assert.deepEqual((await investmentHistory(db, 'b'))[0], large);
  const tooOld = new Date(Date.now() - 3 * 3600000 - 1000).toISOString();
  await put(quoteKey('P0', '', 'USD'),
    { ...quote('P0', '', 'USD', 10), fetchedAt: tooOld }, Date.parse(tooOld) + 300000);
  assert.equal((await observeInvestmentHistory(db, 'b', today)).status, 'unavailable');
  assert.deepEqual((await investmentHistory(db, 'b'))[0], large);
  const fetched = new Date(base).toISOString();
  await put(quoteKey('P0', '', 'USD'),
    { ...quote('P0', '', 'USD', 10), fetchedAt: fetched, asOf: providerAsOf }, Date.parse(fetched) + 300000);
  await put(fxKey('USD'), { ...fx(0.9), rateFetchedAt: tooOld }, Date.parse(tooOld) + 300000);
  assert.deepEqual(await observeInvestmentHistory(db, 'b', today),
    { status: 'unavailable', reason: 'invalid_or_stale_fx' });
  assert.deepEqual((await investmentHistory(db, 'b'))[0], large);
});

test('200 holdings with full quote histories use compact observation bindings', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const name of ['0001_leaf.sql', '0006_investments.sql', '0007_unique_holdings.sql', '0010_investment_history.sql']) {
    const sql = readFileSync('migrations/' + name, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO users(id,email) VALUES('large','large@example.test')").run();
  const now = new Date().toISOString();
  const expires = Date.now() + 300000;
  const history = Array.from({ length: 400 }, (_, i) => ({
    date: `2025-01-${String(i % 28 + 1).padStart(2, '0')}`,
    open: 100.12, high: 101.23, low: 99.87, close: 100.45, volume: 1234567
  }));
  let totalPayloadBytes = 0;
  for (let start = 0; start < 200; start += 10) {
    const statements: D1PreparedStatement[] = [];
    for (let i = start; i < start + 10; i++) {
      const symbol = `S${i}`;
      const payload = JSON.stringify({ symbol, exchange: '', currency: 'USD', price: 10,
        fetchedAt: now, asOf: now, stale: false, staleReason: null, history });
      totalPayloadBytes += Buffer.byteLength(payload);
      statements.push(db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
        .bind(`h${i}`, 'large', symbol, '', 1, 0, 'USD', 'v1'));
      statements.push(db.prepare('INSERT INTO market_cache VALUES(?,?,?)')
        .bind(JSON.stringify([symbol, '', 'USD']), payload, expires));
    }
    await db.batch(statements);
  }
  assert.ok(totalPayloadBytes > 2 * 1024 * 1024);
  await db.prepare('INSERT INTO market_cache VALUES(?,?,?)').bind(
    JSON.stringify(['fx', 'USD', 'EUR']),
    JSON.stringify({ eurRate: 0.9, rateAsOf: now, rateFetchedAt: now }), expires
  ).run();

  const bindSizes: number[] = [];
  let cacheBytes = 0;
  const measured = {
    prepare(sql: string) {
      const statement = db.prepare(sql);
      return { bind(...args: unknown[]) {
        for (const arg of args)
          bindSizes.push(Buffer.byteLength(typeof arg === 'string' ? arg : JSON.stringify(arg)));
        const bound = statement.bind(...args);
        if (!sql.includes('FROM market_cache WHERE key IN')) return bound;
        return { async all() {
          const result = await bound.all<{ payload: string }>();
          for (const row of result.results) {
            cacheBytes += Buffer.byteLength(row.payload);
            assert.equal('history' in JSON.parse(row.payload), false);
          }
          return result;
        } };
      } };
    }
  } as unknown as D1Database;
  const today = now.slice(0, 10);
  assert.equal((await observeInvestmentHistory(measured, 'large', today)).status, 'recorded');
  assert.ok(bindSizes.length > 0);
  assert.ok(Math.max(...bindSizes) < 128 * 1024, `largest bind: ${Math.max(...bindSizes)} bytes`);
  assert.ok(cacheBytes > 0 && cacheBytes < 128 * 1024, `cache projection: ${cacheBytes} bytes`);
  const point = (await investmentHistory(db, 'large'))[0];
  assert.equal(point.eur, 1800);
  assert.equal(point.usd, 2000);
  assert.equal(point.oldestFetchedAt, now);
  assert.equal(point.oldestMarketAsOf, now);
});
