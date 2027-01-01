import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { runScheduledFx } from '../src/lib/server/fx-schedule';

test('planned NYSE sessions account for holidays, early closes, and Eastern DST', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-04T15:00:00Z') });
  const db = { prepare: () => ({ bind: () => ({ first: async () => null }) }) } as unknown as D1Database;
  const cases: [string, string][] = [
    ['2027-01-04T14:29:59Z', 'outside_session'], ['2027-01-04T14:30:00Z', 'not_configured'],
    ['2027-01-04T20:59:59Z', 'not_configured'], ['2027-01-04T21:00:00Z', 'outside_session'],
    ['2027-03-12T14:30:00Z', 'not_configured'], ['2027-03-15T13:29:59Z', 'outside_session'],
    ['2027-03-15T13:30:00Z', 'not_configured'], ['2027-11-08T14:30:00Z', 'not_configured'],
    ['2027-06-05T15:00:00Z', 'outside_session'], ['2027-06-06T15:00:00Z', 'outside_session'],
    ['2027-01-01T15:00:00Z', 'outside_session'], ['2022-01-03T15:00:00Z', 'not_configured'],
    ['2027-12-31T15:00:00Z', 'not_configured'],
    ['2027-01-18T15:00:00Z', 'outside_session'], ['2027-02-15T15:00:00Z', 'outside_session'],
    ['2027-03-26T15:00:00Z', 'outside_session'], ['2027-05-31T15:00:00Z', 'outside_session'],
    ['2022-06-20T15:00:00Z', 'outside_session'], ['2027-06-18T15:00:00Z', 'outside_session'],
    ['2027-07-05T15:00:00Z', 'outside_session'], ['2027-09-06T15:00:00Z', 'outside_session'],
    ['2027-11-25T15:00:00Z', 'outside_session'], ['2027-12-24T15:00:00Z', 'outside_session'],
    ['2021-12-31T15:00:00Z', 'unsupported_calendar'], ['2100-01-04T15:00:00Z', 'unsupported_calendar'],
    ['2027-11-26T17:59:59Z', 'not_configured'], ['2027-11-26T18:00:00Z', 'outside_session'],
    ['2025-07-03T16:59:59Z', 'not_configured'], ['2025-07-03T17:00:00Z', 'outside_session'],
    ['2025-12-24T17:59:59Z', 'not_configured'], ['2025-12-24T18:00:00Z', 'outside_session'],
    ['2024-07-03T17:00:00Z', 'outside_session'], ['2024-07-05T19:59:59Z', 'not_configured'],
    ['2026-07-02T19:59:59Z', 'not_configured'], ['2026-07-03T15:00:00Z', 'outside_session'],
    ['2028-07-03T15:00:00Z', 'not_configured'], ['2028-12-25T15:00:00Z', 'outside_session'],
    ['2023-01-02T15:00:00Z', 'outside_session']
  ];
  for (const [instant, expected] of cases) {
    const now = Date.parse(instant);
    t.mock.timers.setTime(now);
    assert.equal((await runScheduledFx(db, undefined, now)).status, expected, instant);
  }
  t.mock.timers.setTime(Date.parse('2027-01-04T15:00:00Z'));
  assert.equal((await runScheduledFx(db, undefined, Date.parse('2027-01-03T15:00:00Z'))).status, 'outside_session');
  assert.equal((await runScheduledFx(db, undefined, Date.now() + 1000)).status, 'outside_session');
  await assert.rejects(runScheduledFx(db, undefined, NaN), RangeError);
});

test('scheduled FX persists only fresh observations and retries failures, quota and locks', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of readdirSync('migrations').sort().map((f) => 'migrations/' + f)) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  // The planned calendar alone would consider Carter's 2025 mourning day open.
  const start = Date.parse('2025-01-09T15:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let stateCalls = 0, fxCalls = 0;
  let mode: 'failure' | 'old' | 'success' = 'failure';
  let statePayload: unknown = [{ code: 'XNYS', is_market_open: true }];
  let stateFailure = false, oversized = false;
  let advanceOnFetch = 0, advanceOnState = 0;
  let release: (() => void) | undefined;
  let entered: (() => void) | undefined;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.has('apikey'), false);
    assert.equal(new Headers(init?.headers).get('authorization'), 'apikey synthetic-key');
    if (url.pathname === '/market_state') {
      stateCalls++;
      assert.equal(url.searchParams.get('code'), 'XNYS');
      if (entered) {
        entered();
        await new Promise<void>((resolve) => { release = resolve; });
      }
      if (stateFailure) return Response.json({ code: 429 }, { status: 429 });
      if (oversized) return new Response('x'.repeat(65537));
      if (advanceOnState) t.mock.timers.setTime(Date.now() + advanceOnState);
      return Response.json(statePayload);
    }
    fxCalls++;
    assert.equal(url.pathname, '/exchange_rate');
    assert.equal(url.searchParams.get('symbol'), 'USD/EUR');
    if (mode === 'failure') return Response.json({ code: 429 }, { status: 429 });
    const timestamp = Math.floor(Date.now() / 1000) - (mode === 'old' ? 3600 : 1);
    if (advanceOnFetch) t.mock.timers.setTime(Date.now() + advanceOnFetch);
    return Response.json({ symbol: 'USD/EUR', rate: '0.91', timestamp });
  }) as typeof fetch;
  const run = () => runScheduledFx(db, 'synthetic-key', Date.now());
  const count = async () => (await db.prepare('SELECT count(*) AS n FROM fx_history').first<{ n: number }>())!.n;
  const advance = (ms = 300000) => t.mock.timers.setTime(Date.now() + ms);
  assert.equal((await runScheduledFx(db, undefined, start)).status, 'not_configured');
  statePayload = [{ code: 'XNYS', is_market_open: false }];
  assert.equal((await run()).status, 'market_closed');
  assert.equal(fxCalls, 0);
  advance(299999);
  assert.equal((await run()).status, 'retry');
  assert.equal(stateCalls, 1);
  advance(1);
  assert.equal((await run()).status, 'market_closed');
  assert.equal(stateCalls, 2);
  for (const payload of [
    { code: 'XNYS', is_market_open: true }, [], [{ code: 'XNAS', is_market_open: true }],
    [{ code: 'XNYS', is_market_open: 'true' }], [{ code: 'XNYS', is_market_open: true }, { code: 'XNYS', is_market_open: true }]
  ]) {
    advance();
    statePayload = payload;
    assert.equal((await run()).status, 'retry');
    assert.equal(await count(), 0);
    assert.equal(fxCalls, 0);
  }
  advance();
  oversized = true;
  assert.equal((await run()).status, 'retry');
  oversized = false;
  advance();
  stateFailure = true;
  assert.equal((await run()).status, 'retry');
  const callsAfterFailure = stateCalls;
  for (let i = 0; i < 4; i++) {
    advance(60000);
    assert.equal((await run()).status, 'retry');
  }
  assert.equal(stateCalls, callsAfterFailure);
  assert.equal(await count(), 0);
  advance(60000);
  stateFailure = false;
  statePayload = [{ code: 'XNYS', is_market_open: true }];
  await db.prepare('INSERT INTO market_quota(created,credits) VALUES(?,6)').bind(Date.now()).run();
  assert.equal((await run()).status, 'retry');
  assert.equal(stateCalls, callsAfterFailure);
  await db.prepare('DELETE FROM market_quota').run();
  advance();
  assert.equal((await run()).status, 'retry');
  assert.equal(await count(), 0);
  mode = 'old';
  advance();
  assert.equal((await run()).status, 'retry');
  assert.equal(await count(), 0);
  mode = 'success';
  advance();
  const key = JSON.stringify(['fx', 'USD', 'EUR']);
  const old = { eurRate: 0.9, rateAsOf: new Date(Date.now() - 3600000).toISOString(),
    rateFetchedAt: new Date().toISOString() };
  await db.prepare('INSERT OR REPLACE INTO market_cache(key,payload,expires) VALUES(?,?,?)')
    .bind(key, JSON.stringify(old), Date.now() + 300000).run();
  assert.equal((await run()).status, 'retry');
  advance();
  await db.prepare('DELETE FROM market_quota').run();
  await db.prepare('INSERT INTO market_quota(created,credits) VALUES(?,5)').bind(Date.now()).run();
  const fxBeforeQuota = fxCalls;
  assert.equal((await run()).status, 'retry');
  assert.equal(fxCalls, fxBeforeQuota);
  assert.equal((await db.prepare('SELECT sum(credits) AS n FROM market_quota').first<{ n: number }>())!.n, 6);
  assert.equal(await count(), 0);
  await db.prepare('DELETE FROM market_quota').run();
  advance();
  await db.prepare('INSERT INTO market_locks(key,token,expires) VALUES(?,?,?)')
    .bind(key, 'other', Date.now() + 30000).run();
  assert.equal((await run()).status, 'retry');
  await db.prepare('DELETE FROM market_locks').run();

  advance();
  const waiting = new Promise<void>((resolve) => { entered = resolve; });
  const first = run();
  await waiting;
  const concurrent = await Promise.all([run(), run(), run()]);
  assert.ok(concurrent.every((result) => result.status === 'retry'));
  entered = undefined;
  release!();
  assert.equal((await first).status, 'recorded');
  assert.equal(await count(), 1);
  const stored = await db.prepare('SELECT * FROM fx_history').first<{
    market_date: string; usd_eur: number; provider_as_of: string; fetched_at: string; market_state_checked_at: string;
  }>();
  assert.deepEqual(stored, { market_date: '2025-01-09', usd_eur: 0.91,
    provider_as_of: new Date(Date.now() - 1000).toISOString(), fetched_at: new Date().toISOString(),
    market_state_checked_at: new Date().toISOString() });
  const before = stateCalls + fxCalls;
  assert.equal((await run()).status, 'already_recorded');
  assert.equal(stateCalls + fxCalls, before);
  assert.equal(await count(), 1);

  const nextOpen = Date.parse('2027-06-15T13:30:01Z');
  t.mock.timers.setTime(nextOpen);
  const premarket = { eurRate: 0.9, rateAsOf: new Date(nextOpen - 2000).toISOString(),
    rateFetchedAt: new Date(nextOpen).toISOString() };
  await db.prepare('INSERT OR REPLACE INTO market_cache(key,payload,expires) VALUES(?,?,?)')
    .bind(key, JSON.stringify(premarket), nextOpen + 300000).run();
  assert.equal((await run()).status, 'retry');
  assert.equal(await count(), 1);

  t.mock.timers.setTime(Date.parse('2027-06-15T17:00:00Z'));
  advanceOnState = 31000;
  const fxBeforeSlowState = fxCalls;
  assert.equal((await run()).status, 'retry');
  assert.equal(fxCalls, fxBeforeSlowState);
  assert.equal(await count(), 1);
  advanceOnState = 0;
  t.mock.timers.setTime(Date.parse('2027-06-15T19:59:59Z'));
  advanceOnFetch = 2000;
  assert.equal((await run()).status, 'retry');
  assert.equal(await count(), 1);
});
