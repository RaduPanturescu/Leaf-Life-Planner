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
  const remove = { op: 'delete' as const, id };
  await assert.rejects(mutate(env, b, { ...remove, version: original.updated_at }));
  await assert.rejects(mutate(env, b, remove));
  await mutate(env, b, { ...save, id, version: paid.updated_at });
  const corrected = await read();
  assert.ok(corrected);
  assert.equal(corrected.details.payments_made, '0');
  assert.equal(corrected.details.history_locked, '1');
  await assert.rejects(
    mutate(env, b, {
      ...save,
      id,
      version: corrected.updated_at,
      item: { ...item, details: { ...item.details, interest: '5' } }
    })
  );
  await assert.rejects(mutate(env, a, { ...remove, version: corrected.updated_at }));
  await mutate(env, b, { ...remove, version: corrected.updated_at });
  assert.equal(await read(), undefined);
}
