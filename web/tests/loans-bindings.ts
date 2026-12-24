import assert from 'node:assert/strict';
import { blank, type Member } from '../src/lib/model';
import { planner } from '../src/lib/server/read';
import { mutate } from '../src/lib/server/write';

/** Run against the same disposable database as the ownership and storage tests. */
export async function checkLoanVersions(env: App.Platform['env'], a: Member, b: Member) {
  const id = crypto.randomUUID();
  const item = {
    ...blank('loan'),
    title: 'Version fixture',
    details: {
      principal: '1200',
      interest: '0',
      years: '1',
      first_payment_date: '2027-01-15',
      payment_day: '15',
      payments_made: '0'
    }
  };
  const save = { op: 'save' as const, item, keep: [] };
  const read = async () => (await planner(env.DB, b.id)).find((i) => i.id === id);
  await mutate(env, b, { ...save, createId: id });
  const original = await read();
  assert.ok(original);
  const pay = (installment: number) => ({
    ...save,
    id,
    version: original.updated_at,
    installment,
    paymentDate: '2026-12-24',
    item: { ...item, details: { ...item.details, payments_made: String(installment) } }
  });
  await assert.rejects(mutate(env, b, pay(2)));
  await assert.rejects(mutate(env, a, pay(1)));
  const requests = await Promise.allSettled([mutate(env, b, pay(1)), mutate(env, b, pay(1))]);
  assert.equal(requests.filter((r) => r.status === 'fulfilled').length, 1);
  const paid = await read();
  assert.ok(paid);
  assert.equal(paid.details.payments_made, '1');
  assert.equal(paid.details.history_locked, '1');
  let entries = (await planner(env.DB, b.id)).filter((i) => i.title === 'Version fixture · installment 1');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].date, '2026-12-24');
  assert.deepEqual(entries[0].details, {
    budget_type: 'transaction', amount: '100.00', direction: 'expense', category: 'housing'
  });
  assert.equal((await planner(env.DB, a.id)).some((i) => i.id === entries[0].id), false);
  const remove = { op: 'delete' as const, id };
  await assert.rejects(mutate(env, b, { ...remove, version: original.updated_at }));
  await assert.rejects(mutate(env, b, remove));
  await mutate(env, b, { ...save, id, version: paid.updated_at });
  const corrected = await read();
  assert.ok(corrected);
  assert.equal(corrected.details.payments_made, '0');
  assert.equal(corrected.details.history_locked, '1');
  await mutate(env, b, {
    op: 'save', id: entries[0].id, version: entries[0].updated_at, keep: [],
    item: { ...blank('budget', entries[0].date), title: 'Edited loan expense', details: entries[0].details }
  });
  await mutate(env, b, {
    ...pay(1), version: corrected.updated_at,
    item: { ...pay(1).item, title: 'Changed client title' }
  });
  entries = (await planner(env.DB, b.id)).filter((i) => i.kind === 'budget' && i.details.category === 'housing');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, 'Edited loan expense');
  let latest = await read();
  assert.ok(latest);
  await mutate(env, b, { ...save, id, version: latest.updated_at });
  latest = await read();
  assert.ok(latest);
  await mutate(env, b, { op: 'delete', id: entries[0].id, version: entries[0].updated_at });
  await mutate(env, b, { ...pay(1), version: latest.updated_at });
  assert.equal((await planner(env.DB, b.id)).some((i) => i.kind === 'budget' && i.details.category === 'housing'), false);
  const repaid = await read();
  assert.ok(repaid);
  await env.DB.prepare(`CREATE TRIGGER reject_loan_expense BEFORE INSERT ON items
    WHEN NEW.kind='budget' BEGIN SELECT RAISE(ABORT,'test failure'); END`).run();
  await assert.rejects(mutate(env, b, {
    ...pay(2), version: repaid.updated_at, paymentDate: '2026-12-25'
  }));
  assert.equal((await read())?.details.payments_made, '1');
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM loan_payments WHERE owner=? AND loan=? AND installment=2')
    .bind(b.id, id).first<{ n: number }>())?.n, 0);
  await env.DB.prepare('DROP TRIGGER reject_loan_expense').run();
  await mutate(env, b, { ...pay(2), version: repaid.updated_at, paymentDate: '2026-12-25' });
  const afterSecond = await read();
  assert.ok(afterSecond);
  const second = (await planner(env.DB, b.id)).find((i) => i.title === 'Version fixture · installment 2');
  assert.equal(second?.details.amount, '100.00');
  await assert.rejects(
    mutate(env, b, {
      ...save,
      id,
      version: afterSecond.updated_at,
      item: { ...item, details: { ...item.details, interest: '5' } }
    })
  );
  await assert.rejects(mutate(env, a, { ...remove, version: afterSecond.updated_at }));
  await mutate(env, b, { ...remove, version: afterSecond.updated_at });
  assert.equal(await read(), undefined);
  assert.ok((await planner(env.DB, b.id)).some((i) => i.id === second?.id));

  const largeId = crypto.randomUUID();
  const large = {
    ...item, title: '🌿'.repeat(50),
    details: { ...item.details, principal: '1000000000.01', years: '0.083333333333' }
  };
  await mutate(env, b, { ...save, item: large, createId: largeId });
  const before = (await planner(env.DB, b.id)).find((i) => i.id === largeId)!;
  await assert.rejects(mutate(env, b, {
    ...save, id: largeId, version: before.updated_at, installment: 1, paymentDate: '2026-12-24',
    item: { ...large, details: { ...large.details, payments_made: '1' } }
  }), (error: any) => /exceeds the supported budget transaction amount/.test(error.body?.message));
  const after = (await planner(env.DB, b.id)).find((i) => i.id === largeId)!;
  assert.equal(after.updated_at, before.updated_at);
  assert.equal(after.details.payments_made, '0');
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM loan_payments WHERE owner=? AND loan=?')
    .bind(b.id, largeId).first<{ n: number }>())?.n, 0);
  await mutate(env, b, { op: 'delete', id: largeId, version: before.updated_at });
}
