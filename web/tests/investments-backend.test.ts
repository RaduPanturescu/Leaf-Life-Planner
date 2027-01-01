import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { changeHolding, holdings, investmentCommand } from '../src/lib/server/investments';
import { market, marketQuery, MarketRetry } from '../src/lib/server/market';
import { authenticate } from '../src/lib/server/auth';
import { mutate } from '../src/lib/server/write';
import { GET as marketRoute } from '../src/routes/market/+server';

test('investments: owner isolation, strict validation, optimistic concurrency and shared market limits', async (t) => {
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
  const sample = { symbol: 'AAPL', exchange: 'NASDAQ', shares: 1.5, averagePrice: 12, currency: 'USD' };
  assert.equal(investmentCommand.safeParse({ action: 'save', holding: { ...sample, shares: -1 } }).success, false);
  assert.equal(investmentCommand.safeParse({ action: 'save', holding: { ...sample, secret: 'x' } }).success, false);
  assert.equal(investmentCommand.safeParse({ action: 'save', holding: { ...sample, id: crypto.randomUUID() } }).success, false);
  assert.equal(investmentCommand.safeParse({ action: 'save', holding: { ...sample, exchange: '' } }).success, true);
  assert.equal(marketQuery.safeParse({ ...sample }).success, false);
  const created = await changeHolding(db, a, { action: 'save', holding: sample });
  const saved = created[0] as typeof sample & { id: string; updatedAt: string };
  assert.equal(saved.symbol, 'AAPL');
  await assert.rejects(changeHolding(db, a, { action: 'save', holding: sample }), (e: unknown) =>
    (e as { status: number }).status === 409);
  assert.equal((await holdings(db, a)).length, 1);
  assert.deepEqual(await holdings(db, b), []);
  await assert.rejects(changeHolding(db, b, { action: 'delete', id: saved.id, updatedAt: saved.updatedAt }));
  await assert.rejects(changeHolding(db, b, {
    action: 'save', holding: { ...sample, id: saved.id, updatedAt: saved.updatedAt }
  }));
  const edited = await changeHolding(db, a, {
    action: 'save', holding: { ...sample, shares: 2, id: saved.id, updatedAt: saved.updatedAt }
  });
  const current = edited[0] as typeof saved;
  assert.notEqual(current.updatedAt, saved.updatedAt);
  await assert.rejects(changeHolding(db, a, { action: 'delete', id: saved.id, updatedAt: saved.updatedAt }));
  await changeHolding(db, a, { action: 'delete', id: saved.id, updatedAt: current.updatedAt });
  assert.deepEqual(await holdings(db, a), []);
  const issuedAt = Math.floor(Date.now() / 1000) - 60;
  const admin = await authenticate(db, 'admin@example.test', 'admin-subject', issuedAt);
  const member = await authenticate(db, 'member@example.test', 'member-subject', issuedAt);
  const memberHoldings = await changeHolding(db, member.id, { action: 'save', holding: sample });
  await mutate(proxy.env, admin, { op: 'account', action: 'remove', id: member.id });
  await assert.rejects(authenticate(db, member.email, 'member-subject', issuedAt + 120));
  assert.deepEqual(await holdings(db, member.id), memberHoldings);
  await assert.rejects(db.prepare('DELETE FROM users WHERE id=?').bind(member.id).run());
  await mutate(proxy.env, admin, { op: 'allow', email: member.email });
  assert.equal((await authenticate(db, member.email, 'member-subject', issuedAt + 120)).id, member.id);
  assert.deepEqual(await holdings(db, member.id), memberHoldings);
  for (let n = 0; n < 200; n++) {
    await db.prepare(`INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(), a, `A${n}`, 'X', 1, 0, 'EUR', new Date().toISOString()).run();
  }
  await assert.rejects(changeHolding(db, a, { action: 'save', holding: sample }), (e: unknown) =>
    (e as { status: number }).status === 409);

  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls: string[] = [];
  let quoteOverrides: Record<string, unknown> = {};
  let metaOverrides: Record<string, unknown> = {};
  let fxOverrides: Record<string, unknown> = {};
  let fail = false;
  let failFx = false;
  const exchanges: (string | null)[] = [];
  const mics: (string | null)[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname !== '/exchange_rate') {
      exchanges.push(url.searchParams.get('exchange'));
      mics.push(url.searchParams.get('mic_code'));
    }
    assert.equal(url.searchParams.has('apikey'), false);
    assert.equal(new Headers(init?.headers).get('authorization'), 'apikey test-secret');
    if (fail || (failFx && url.pathname === '/exchange_rate'))
      return Response.json({ code: 429, status: 'error' }, { headers: { 'retry-after': '123' } });
    const now = Math.floor(Date.now() / 1000);
    const s = url.searchParams.get('symbol');
    let data: object;
    if (url.pathname === '/quote')
      data = { symbol: s, exchange: 'NASDAQ', mic_code: 'XNAS', currency: 'USD', close: '100',
        timestamp: now - 4 * 86400, last_quote_at: now - 3 * 86400, ...quoteOverrides };
    else if (url.pathname === '/time_series')
      data = { meta: { symbol: s, exchange: 'NASDAQ', mic_code: 'XNAS', currency: 'USD', ...metaOverrides },
        values: [{ datetime: '2021-09-16', close: '99' }] };
    else data = { symbol: s, rate: 0.9, timestamp: now - 3 * 86400, ...fxOverrides };
    return Response.json(data);
  }) as typeof fetch;
  const query = { symbol: 'AAPL', exchange: '', currency: 'USD' };
  await assert.rejects(market(db, undefined, query), (e: unknown) => (e as { status: number }).status === 503);
  const quote = await market(db, 'test-secret', query);
  assert.equal(quote.price, 100);
  assert.equal(quote.eurRate, 0.9);
  assert.equal(quote.history[0].close, 99);
  assert.equal(quote.resolvedExchange, 'NASDAQ');
  assert.equal(quote.asOfSource, 'last_quote_at');
  assert.ok(Date.parse(quote.asOf) < Date.now() - 2 * 86400000);
  assert.ok(Date.parse(quote.rateAsOf!) < Date.now() - 2 * 86400000);
  assert.equal(quote.stale, false);
  assert.equal(quote.staleReason, null);
  assert.ok(!JSON.stringify(quote).includes('test-secret'));
  assert.deepEqual(await market(db, 'test-secret', query), quote);
  assert.equal(calls.length, 3);
  const second = await market(db, 'test-secret', { ...query, symbol: 'MSFT', exchange: 'XNAS' });
  assert.equal(second.rateFetchedAt, quote.rateFetchedAt);
  assert.deepEqual(calls, ['/exchange_rate', '/quote', '/time_series', '/quote', '/time_series']);
  assert.deepEqual(exchanges, [null, null, null, null]);
  assert.deepEqual(mics, [null, null, 'XNAS', 'XNAS']);
  await assert.rejects(market(db, 'test-secret', { ...query, symbol: 'GOOG' }),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'minute_quota' && e.retryAfter > 0 && e.retryAfter <= 60);
  const response = await marketRoute({
    url: new URL('https://leaf.test/market?symbol=GOOG&currency=USD'),
    locals: { demo: false }, platform: { env: { DB: db, TWELVE_DATA_API_KEY: 'test-secret' } }
  } as Parameters<typeof marketRoute>[0]);
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('retry-after')) > 0);
  const limited = await response.json() as { reason: string; retryAfter: number; message: string };
  assert.equal(limited.reason, 'minute_quota');
  assert.equal(Number(response.headers.get('retry-after')), limited.retryAfter);
  assert.ok(limited.message);
  await db.prepare('UPDATE market_cache SET expires=0 WHERE key=?')
    .bind(JSON.stringify([query.symbol, query.exchange, query.currency])).run();
  const callsBefore = calls.length;
  const stale = await market(db, 'test-secret', query);
  assert.equal(stale.stale, true);
  assert.equal(stale.staleReason, 'cache_expired');
  assert.equal(stale.retryAfter, 0);
  assert.equal(calls.length, callsBefore);
  assert.equal(stale.fetchedAt, quote.fetchedAt);
  assert.equal(stale.asOf, quote.asOf);
  const staleLimit = await market(db, 'test-secret', query, true);
  assert.equal(staleLimit.staleReason, 'minute_quota');
  assert.ok(staleLimit.retryAfter! > 0);
  const staleResponse = await marketRoute({
    url: new URL('https://leaf.test/market?symbol=AAPL&currency=USD'),
    locals: { demo: false }, platform: { env: { DB: db, TWELVE_DATA_API_KEY: 'test-secret' } }
  } as Parameters<typeof marketRoute>[0]);
  const stalePayload = await staleResponse.json() as { stale: boolean; staleReason: string; retryAfter: number };
  assert.equal(staleResponse.status, 200);
  assert.deepEqual([stalePayload.stale, stalePayload.staleReason, stalePayload.retryAfter], [true, 'cache_expired', 0]);
  const staleRetryResponse = await marketRoute({
    url: new URL('https://leaf.test/market?symbol=AAPL&currency=USD&refresh=1'),
    locals: { demo: false }, platform: { env: { DB: db, TWELVE_DATA_API_KEY: 'test-secret' } }
  } as Parameters<typeof marketRoute>[0]);
  const staleRetryPayload = await staleRetryResponse.json() as { stale: boolean; staleReason: string; retryAfter: number };
  assert.equal(staleRetryPayload.staleReason, 'minute_quota');
  assert.ok(staleRetryPayload.retryAfter > 0);

  await db.prepare('DELETE FROM market_quota').run();
  fail = true;
  const staleOnProviderLimit = await market(db, 'test-secret', query, true);
  assert.equal(staleOnProviderLimit.fetchedAt, quote.fetchedAt);
  assert.equal(staleOnProviderLimit.stale, true);
  assert.equal(staleOnProviderLimit.staleReason, 'provider_rate_limit');
  fail = false;
  await db.prepare('DELETE FROM market_quota').run();
  await db.prepare('UPDATE market_cache SET expires=0 WHERE key=?')
    .bind(JSON.stringify(['fx', 'USD', 'EUR'])).run();
  failFx = true;
  const staleFx = await market(db, 'test-secret', query, true);
  assert.equal(staleFx.stale, true);
  assert.equal(staleFx.staleReason, 'provider_rate_limit');
  assert.equal(staleFx.rateFetchedAt, quote.rateFetchedAt);
  assert.equal(staleFx.rateAsOf, quote.rateAsOf);
  assert.equal(staleFx.retryAfter, 123);
  failFx = false;
  const reset = async () => {
    await db.prepare('DELETE FROM market_quota').run();
    await db.prepare('DELETE FROM market_cache').run();
    calls = [];
    quoteOverrides = {}; metaOverrides = {}; fxOverrides = {};
  };
  const bad = async () => assert.rejects(market(db, 'test-secret', query),
    (e: unknown) => (e as { status: number }).status === 502);
  await reset(); fail = true;
  await assert.rejects(market(db, 'test-secret', query),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'provider_rate_limit' && e.retryAfter === 123);
  fail = false;
  await reset(); metaOverrides = { exchange: 'NYSE', mic_code: 'XNYS' }; await bad();
  await reset(); metaOverrides = { currency: 'GBP' }; await bad();
  await reset(); quoteOverrides = { currency: 'GBP' }; await bad();
  await reset(); fxOverrides = { symbol: 'EUR/USD' }; await bad();
  await reset(); fxOverrides = { timestamp: null }; await bad();
  await reset(); fxOverrides = { timestamp: Math.floor(Date.now() / 1000) + 3600 }; await bad();
  await reset(); quoteOverrides = { last_quote_at: 'not-a-timestamp' }; await bad();
  await reset(); quoteOverrides = { last_quote_at: null, timestamp: null }; await bad();
  await reset(); quoteOverrides = { last_quote_at: null };
  const bar = await market(db, 'test-secret', query);
  assert.equal(bar.asOfSource, 'timestamp');
  await reset(); quoteOverrides = { currency: 'EUR' }; metaOverrides = { currency: 'EUR' };
  const eur = await market(db, 'test-secret', { ...query, currency: 'EUR' });
  assert.equal(eur.eurRate, 1);
  assert.equal(eur.rateAsOf, null);
  assert.equal(eur.rateFetchedAt, null);
  assert.equal(calls.length, 2);

  await reset();
  await db.prepare('INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)')
    .bind(JSON.stringify([query.symbol, query.exchange, query.currency]), 'other', Date.now() + 30000).run();
  await assert.rejects(market(db, 'test-secret', query),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'refresh_in_progress' && e.retryAfter === 2);
  assert.equal(calls.length, 0);
  await db.prepare('DELETE FROM market_locks').run();
  await db.prepare('INSERT INTO market_quota(created,credits) VALUES(?,?)').bind(Date.now() - 60001, 600).run();
  await assert.rejects(market(db, 'test-secret', query),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'daily_quota' && e.retryAfter > 86000);
  assert.equal(calls.length, 0);
  const dailyResponse = await marketRoute({
    url: new URL('https://leaf.test/market?symbol=AAPL&currency=USD&refresh=1'),
    locals: { demo: false }, platform: { env: { DB: db, TWELVE_DATA_API_KEY: 'test-secret' } }
  } as Parameters<typeof marketRoute>[0]);
  const daily = await dailyResponse.json() as { reason: string; retryAfter: number };
  assert.equal(dailyResponse.status, 429);
  assert.equal(daily.reason, 'daily_quota');
  assert.equal(Number(dailyResponse.headers.get('retry-after')), daily.retryAfter);
  await db.prepare('INSERT INTO market_cache(key,payload,expires) VALUES(?,?,?)')
    .bind(JSON.stringify([query.symbol, query.exchange, query.currency]), JSON.stringify(quote), 0).run();
  const dailyStale = await market(db, 'test-secret', query, true);
  assert.equal(dailyStale.staleReason, 'daily_quota');
  assert.equal(dailyStale.fetchedAt, quote.fetchedAt);
  assert.ok(dailyStale.retryAfter! > 86000);
  const unconfigured = await market(db, undefined, query);
  assert.equal(unconfigured.staleReason, 'not_configured');
  assert.equal(unconfigured.retryAfter, null);
  await db.prepare('DELETE FROM market_quota').run();
  await db.prepare('INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)')
    .bind(JSON.stringify([query.symbol, query.exchange, query.currency]), 'other', Date.now() + 30000).run();
  const lockedStale = await market(db, 'test-secret', query, true);
  assert.equal(lockedStale.staleReason, 'refresh_in_progress');
  assert.equal(lockedStale.retryAfter, 2);
  await db.prepare('DELETE FROM market_locks').run();
  quoteOverrides = { currency: 'GBP' };
  const providerErrorStale = await market(db, 'test-secret', query, true);
  assert.equal(providerErrorStale.staleReason, 'provider_error');
  assert.equal(providerErrorStale.retryAfter, 60);
  assert.equal(providerErrorStale.fetchedAt, quote.fetchedAt);
});
