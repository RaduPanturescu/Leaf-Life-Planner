import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { changeHolding, investmentCommand } from '../src/lib/server/investments';
import { validBudget } from '../src/lib/budget';
import { POST } from '../src/routes/investments/+server';
import type { Details } from '../src/lib/model';

test('sale date accepts through tomorrow UTC across year boundaries', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-12-31T23:59:59Z') });
  const command = { action: 'sell', requestId: crypto.randomUUID(), id: crypto.randomUUID(),
    updatedAt: '2024-12-01T00:00:00.000Z', shares: '1', unitPrice: '1', totalEur: '1.00' };
  for (const date of ['2020-02-29', '2024-12-31', '2025-01-01'])
    assert.equal(investmentCommand.safeParse({ ...command, date }).success, true, date);
  for (const date of ['2025-01-02', '2025-02-29', '0000-01-01'])
    assert.equal(investmentCommand.safeParse({ ...command, date }).success, false, date);
  t.mock.timers.tick(1000);
  assert.equal(investmentCommand.safeParse({ ...command, date: '2025-01-02' }).success, true);
  assert.equal(investmentCommand.safeParse({ ...command, date: '2025-01-03' }).success, false);
});

test('sales are exact, atomic, isolated and retryable', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of [...readdirSync('migrations').sort().map((f) => 'migrations/' + f), 'scripts/dev.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  const [a, b] = (await db.prepare('SELECT id FROM users ORDER BY id').all<{ id: string }>()).results.map((v) => v.id);
  const sample = { symbol: 'ABC', exchange: 'TEST', shares: 0.3, averagePrice: 1, currency: 'USD' };
  const saved = (await changeHolding(db, a, { action: 'save', holding: sample }))[0] as typeof sample & { id: string; updatedAt: string };
  const sale = { action: 'sell' as const, requestId: crypto.randomUUID(), id: saved.id,
    updatedAt: saved.updatedAt, shares: '0.1', unitPrice: '12.345678', totalEur: '1.23', date: '2020-02-29' };
  const rejected = (e: unknown) => (e as { status?: number }).status === 409;

  for (const patch of [
    { shares: '0' }, { shares: '0.0000001' }, { shares: '1000000000.000001' },
    { shares: 0.1 }, { shares: '1e-1' }, { unitPrice: '0' }, { unitPrice: '0.0000001' },
    { unitPrice: '1000000000.000001' }, { totalEur: '0.001' }, { totalEur: '0' },
    { totalEur: '1000000000.01' }, { date: '2023-02-29' }, { date: '9999-01-01' },
    { date: '0000-01-01' }, { requestId: 'not-a-uuid' }, { extra: 'x' }
  ]) assert.equal(investmentCommand.safeParse({ ...sale, ...patch }).success, false, JSON.stringify(patch));
  assert.equal(investmentCommand.safeParse(sale).success, true);
  assert.equal(investmentCommand.safeParse({ ...sale, totalEur: '1000000000.00' }).success, true);
  await assert.rejects(changeHolding(db, b, sale), rejected);
  await assert.rejects(changeHolding(db, a, { ...sale, shares: '0.300001' }), rejected);

  // Failure while creating the income must roll back both the receipt and holding change.
  await db.prepare(`CREATE TRIGGER reject_test_income BEFORE INSERT ON items
    WHEN NEW.kind='budget' BEGIN SELECT RAISE(ABORT,'test failure'); END;`).run();
  await assert.rejects(changeHolding(db, a, sale));
  assert.equal((await db.prepare('SELECT shares FROM investment_holdings WHERE id=?').bind(saved.id).first<{ shares: number }>())?.shares, 0.3);
  assert.equal(await db.prepare('SELECT request_id FROM investment_sales WHERE request_id=?').bind(sale.requestId).first(), null);
  await db.prepare('DROP TRIGGER reject_test_income').run();

  const post = async (command: unknown, owner = a) => POST({
    platform: { env: { DB: db } }, locals: { demo: false, user: { id: owner } },
    request: new Request('https://leaf.test/investments', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(command) })
  } as Parameters<typeof POST>[0]);
  const response = await post(sale);
  const result = await response.json() as { holdings: (typeof saved)[] };
  assert.deepEqual(Object.keys(result), ['holdings']);
  assert.equal(result.holdings[0].shares, 0.2);
  assert.notEqual(result.holdings[0].updatedAt, saved.updatedAt);
  const rows = await db.prepare('SELECT * FROM items WHERE owner=?').bind(a).all<{
    id: string; kind: 'budget'; title: string; date: string; priority: 'medium'; notes: string;
    completed: number; details: string;
  }>();
  assert.equal(rows.results.length, 1);
  const entry = rows.results[0];
  assert.equal(entry.date, sale.date);
  assert.match(entry.title, /ABC.*12\.345678 USD/);
  const details = JSON.parse(entry.details) as Details;
  assert.deepEqual(details, { budget_type: 'transaction', direction: 'income', category: 'custom:Investment sale', amount: '1.23' });
  assert.equal(validBudget({ ...entry, completed: false, details }), true);
  assert.deepEqual(await (await post(sale)).json(), result);
  await assert.rejects(post({ ...sale, totalEur: '1.24' }), rejected);
  await assert.rejects(post(sale, b), rejected);
  await assert.rejects(post({ ...sale, requestId: crypto.randomUUID() }), rejected);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM items').first<{ n: number }>())?.n, 1);

  const full = { ...sale, requestId: crypto.randomUUID(), updatedAt: result.holdings[0].updatedAt, shares: '0.2' };
  const final = await (await post(full)).json() as { holdings: unknown[] };
  assert.deepEqual(final.holdings, []);
  assert.deepEqual(await (await post(full)).json(), final);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM items').first<{ n: number }>())?.n, 2);
  // Deleting an ordinary budget entry never deletes its durable idempotency receipt.
  await db.prepare('DELETE FROM items WHERE id=? AND owner=?').bind(entry.id, a).run();
  await post(sale);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM items').first<{ n: number }>())?.n, 1);

  const other = (await changeHolding(db, a, { action: 'save', holding: sample }))[0] as typeof saved;
  const edited = (await changeHolding(db, a, { action: 'save',
    holding: { ...sample, id: other.id, updatedAt: other.updatedAt, shares: 0.4 } }))[0] as typeof saved;
  await changeHolding(db, a, { action: 'delete', id: edited.id, updatedAt: edited.updatedAt });
  assert.equal((await db.prepare('SELECT count(*) AS n FROM items').first<{ n: number }>())?.n, 1);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM investment_sales').first<{ n: number }>())?.n, 2);

  const concurrent = (await changeHolding(db, a, { action: 'save', holding: sample }))[0] as typeof saved;
  const retry = { ...sale, id: concurrent.id, updatedAt: concurrent.updatedAt, requestId: crypto.randomUUID() };
  await Promise.all([post(retry), post(retry)]);
  assert.equal((await db.prepare('SELECT shares FROM investment_holdings WHERE id=?')
    .bind(concurrent.id).first<{ shares: number }>())?.shares, 0.2);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM investment_sales').first<{ n: number }>())?.n, 3);

  const updated = (await db.prepare('SELECT updated_at AS updatedAt FROM investment_holdings WHERE id=?')
    .bind(concurrent.id).first<{ updatedAt: string }>())!;
  const competitors = await Promise.allSettled([
    post({ ...retry, requestId: crypto.randomUUID(), updatedAt: updated.updatedAt, shares: '0.2' }),
    post({ ...retry, requestId: crypto.randomUUID(), updatedAt: updated.updatedAt, shares: '0.2' })
  ]);
  assert.equal(competitors.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(competitors.filter((r) => r.status === 'rejected' && rejected(r.reason)).length, 1);

  const tiny = (await changeHolding(db, b, { action: 'save',
    holding: { ...sample, shares: 0.000001 } }))[0] as typeof saved;
  await post({ ...sale, id: tiny.id, updatedAt: tiny.updatedAt, shares: '0.000001',
    requestId: crypto.randomUUID() }, b);
  assert.equal(await db.prepare('SELECT id FROM investment_holdings WHERE id=?').bind(tiny.id).first(), null);
  const legacyId = crypto.randomUUID();
  await db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
    .bind(legacyId, b, sample.symbol, sample.exchange, 0.0000001, sample.averagePrice,
      sample.currency, new Date().toISOString()).run();
  const imprecise = (await db.prepare(
    'SELECT id,updated_at AS updatedAt,shares FROM investment_holdings WHERE id=? AND owner=?'
  ).bind(legacyId, b).first()) as typeof saved;
  await assert.rejects(post({ ...sale, id: imprecise.id, updatedAt: imprecise.updatedAt,
    shares: '0.000001', requestId: crypto.randomUUID() }, b), rejected);
  const large = (await changeHolding(db, b, { action: 'save',
    holding: { ...sample, symbol: 'MAX', shares: 1000000000 } }))
    .find((h) => (h as typeof saved).symbol === 'MAX') as typeof saved;
  await post({ ...sale, id: large.id, updatedAt: large.updatedAt, shares: '0.000001',
    requestId: crypto.randomUUID() }, b);
  assert.equal((await db.prepare('SELECT shares FROM investment_holdings WHERE id=?')
    .bind(large.id).first<{ shares: number }>())?.shares, 999999999.999999);
});

test('holding writes enforce sellable precision without hiding legacy holdings', async (t) => {
  const proxy = await getPlatformProxy<App.Platform['env']>({ persist: false });
  t.after(() => proxy.dispose());
  const db = proxy.env.DB;
  for (const file of [...readdirSync('migrations').sort().map((f) => 'migrations/' + f), 'scripts/dev.sql']) {
    const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
    for (const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [])
      await db.prepare(stmt).run();
  }
  const owner = '00000000-0000-4000-8000-000000000001';
  const sample = { symbol: 'ABC', exchange: 'TEST', averagePrice: 1, currency: 'USD' };
  const post = async (command: unknown) => POST({
    platform: { env: { DB: db } }, locals: { demo: false, user: { id: owner } },
    request: new Request('https://leaf.test/investments', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(command) })
  } as Parameters<typeof POST>[0]);
  const bad = (e: unknown) => (e as { status?: number }).status === 400;
  const id = crypto.randomUUID();
  const updatedAt = '2020-01-01T00:00:00.000Z';
  await db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
    .bind(id, owner, sample.symbol, sample.exchange, 1000000000.1, 1, sample.currency, updatedAt).run();
  for (const shares of [0, -1, 0.0000001, 0.1234567, 1000000000.000001, 1e12]) {
    assert.equal(investmentCommand.safeParse({ action: 'save', holding: { ...sample, shares } }).success, false);
    await assert.rejects(post({ action: 'save', holding: { ...sample, shares } }), bad);
    await assert.rejects(post({ action: 'save', holding: { ...sample, id, updatedAt, shares } }), bad);
  }
  for (const shares of [0.000001, 0.123456, 999999999.999999, 1000000000])
    assert.equal(investmentCommand.safeParse({ action: 'save', holding: { ...sample, shares } }).success, true);
  const { holdings: list } = await (await post({ action: 'save', holding: {
    ...sample, symbol: 'VALID', shares: 0.000001
  } })).json() as { holdings: { id: string; shares: number; updatedAt: string }[] };
  assert.equal(list.find((h) => h.id === id)?.shares, 1000000000.1);
  const corrected = await (await post({ action: 'save', holding: {
    ...sample, id, updatedAt, shares: 1000000000
  } })).json() as { holdings: { id: string; shares: number; updatedAt: string }[] };
  const current = corrected.holdings.find((h) => h.id === id)!;
  assert.equal(current.shares, 1000000000);
  await post({ action: 'delete', id, updatedAt: current.updatedAt });
  assert.equal(await db.prepare('SELECT id FROM investment_holdings WHERE id=?').bind(id).first(), null);
  const legacyDelete = crypto.randomUUID();
  await db.prepare('INSERT INTO investment_holdings VALUES(?,?,?,?,?,?,?,?)')
    .bind(legacyDelete, owner, 'LEGACY', sample.exchange, 0.0000001, 1, sample.currency, updatedAt).run();
  await post({ action: 'delete', id: legacyDelete, updatedAt });
  assert.equal(await db.prepare('SELECT id FROM investment_holdings WHERE id=?').bind(legacyDelete).first(), null);
});
