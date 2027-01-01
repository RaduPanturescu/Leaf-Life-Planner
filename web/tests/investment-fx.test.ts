import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { investmentFx, MarketRetry } from '../src/lib/server/market';
import { GET } from '../src/routes/investment-fx/+server';

test('investment FX shares cache and quota, returns stale data safely and validates provider data', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of readdirSync('migrations').sort().map((f) => 'migrations/' + f)) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let calls = 0;
  let symbol = 'USD/EUR';
  let failure = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.pathname, '/exchange_rate');
    assert.equal(url.searchParams.get('symbol'), 'USD/EUR');
    assert.equal(url.searchParams.has('apikey'), false);
    assert.equal(new Headers(init?.headers).get('authorization'), 'apikey synthetic-key');
    if (failure) return Response.json({ code: 429 }, { status: 429, headers: { 'retry-after': '42' } });
    return Response.json({ symbol, rate: '0.91', timestamp: Math.floor(Date.now() / 1000) - 86400 });
  }) as typeof fetch;
  const key = JSON.stringify(['fx', 'USD', 'EUR']);
  const event = { url: new URL('https://leaf.test/investment-fx'),
    locals: { demo: false }, platform: { env: { DB: db, TWELVE_DATA_API_KEY: 'synthetic-key' } } };
  await assert.rejects(investmentFx(db, undefined), (e: unknown) => (e as { status: number }).status === 503);
  const response = await GET(event as Parameters<typeof GET>[0]);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const data = await response.json() as { usdEur: number; asOf: string; fetchedAt: string; stale: boolean; retryAfter: number | null };
  assert.equal(data.usdEur, 0.91);
  assert.equal(data.stale, false);
  assert.equal(data.retryAfter, null);
  assert.ok(Date.parse(data.asOf) < Date.now() - 23 * 3600000);
  assert.deepEqual(await investmentFx(db, 'synthetic-key'), data);
  assert.equal(calls, 1);
  const stored = await db.prepare('SELECT payload FROM market_cache WHERE key=?').bind(key).first<{ payload: string }>();
  assert.deepEqual(JSON.parse(stored!.payload), { eurRate: data.usdEur, rateAsOf: data.asOf, rateFetchedAt: data.fetchedAt });
  await db.prepare('UPDATE market_cache SET expires=0 WHERE key=?').bind(key).run();
  assert.deepEqual(await investmentFx(db, undefined), { ...data, stale: true, retryAfter: null });
  failure = true;
  assert.deepEqual(await investmentFx(db, 'synthetic-key'), { ...data, stale: true, retryAfter: 42 });
  failure = false;
  await db.prepare('DELETE FROM market_quota').run();
  await db.prepare('INSERT INTO market_quota(created,credits) VALUES(?,?)').bind(Date.now(), 6).run();
  const callCount = calls;
  const stale = await investmentFx(db, 'synthetic-key');
  assert.equal(stale.stale, true);
  assert.ok(stale.retryAfter! > 0);
  assert.equal(calls, callCount);
  await db.prepare('DELETE FROM market_cache').run();
  const limited = await GET(event as Parameters<typeof GET>[0]);
  assert.equal(limited.status, 429);
  const body = await limited.json() as { reason: string; retryAfter: number };
  assert.equal(body.reason, 'minute_quota');
  assert.equal(limited.headers.get('retry-after'), String(body.retryAfter));
  await db.prepare('DELETE FROM market_quota').run();
  await db.prepare('INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)')
    .bind(key, 'other', Date.now() + 30000).run();
  await assert.rejects(investmentFx(db, 'synthetic-key'),
    (e: unknown) => e instanceof MarketRetry && e.reason === 'refresh_in_progress');
  await db.prepare('DELETE FROM market_locks').run();
  symbol = 'EUR/USD';
  await assert.rejects(investmentFx(db, 'synthetic-key'), (e: unknown) => (e as { status: number }).status === 502);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM market_locks').first<{ n: number }>())?.n, 0);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM market_cache').first<{ n: number }>())?.n, 0);
  await assert.rejects(async () => GET({ ...event, url: new URL('https://leaf.test/investment-fx?x=1') } as Parameters<typeof GET>[0]),
    (e: unknown) => (e as { status: number }).status === 400);
});
