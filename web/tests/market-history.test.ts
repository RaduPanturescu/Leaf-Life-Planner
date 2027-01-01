import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { market } from '../src/lib/server/market';

test('market requests 400 daily bars and rejects oversized history without extra calls', async (t) => {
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
  let count = 400;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname === '/quote')
      return Response.json({ symbol: 'ABC', exchange: 'TEST', mic_code: 'XABC', currency: 'EUR',
        close: '100', timestamp: Math.floor(Date.now() / 1000) });
    assert.equal(url.pathname, '/time_series');
    assert.equal(url.searchParams.get('interval'), '1day');
    assert.equal(url.searchParams.get('outputsize'), '400');
    return Response.json({ meta: { symbol: 'ABC', exchange: 'TEST', mic_code: 'XABC', currency: 'EUR' },
      values: Array.from({ length: count }, (_, n) => ({
        datetime: new Date(Date.now() - n * 86400000).toISOString().slice(0, 10), close: '100'
      })) });
  }) as typeof fetch;
  const query = { symbol: 'ABC', exchange: 'XABC', currency: 'EUR' };
  const quote = await market(db, 'synthetic-key', query);
  assert.equal(quote.history.length, 400);
  assert.ok(Date.parse(quote.history.at(-1)!.date) - Date.parse(quote.history[0].date) >= 365 * 86400000);
  assert.deepEqual(calls, ['/quote', '/time_series']);
  assert.equal((await db.prepare('SELECT sum(credits) AS n FROM market_quota').first<{ n: number }>())?.n, 2);
  assert.equal((await market(db, 'synthetic-key', query)).history.length, 400);
  assert.equal(calls.length, 2);
  await db.prepare('DELETE FROM market_cache').run();
  await db.prepare('DELETE FROM market_quota').run();
  count = 401;
  await assert.rejects(market(db, 'synthetic-key', query), (e: unknown) => (e as { status: number }).status === 502);
  assert.equal(calls.length, 4);
});
