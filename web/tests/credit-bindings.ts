import assert from 'node:assert/strict';
import { blank, type Member } from '../src/lib/model';
import { mutate } from '../src/lib/server/write';
import { planner } from '../src/lib/server/read';

export async function checkCreditCards(env: App.Platform['env'], owner: Member, other: Member) {
  const draft = {
    ...blank('budget'),
    title: 'Test card',
    details: { budget_type: 'card' as const, debt: '20', limit: '100' }
  };
  const create = {
    op: 'card_create' as const,
    createId: crypto.randomUUID(),
    item: draft,
    date: '2026-03-01'
  };
  await assert.rejects(mutate(env, owner, { op: 'save', item: draft, keep: [] }));
  await mutate(env, owner, create);
  await assert.rejects(mutate(env, owner, create));
  let items = await planner(env.DB, owner.id);
  let card = items.find((i) => i.title === 'Test card')!;
  const opening = items.find((i) => i.details.card_id === card.id)!;
  assert.equal(opening.details.direction, 'expense');
  assert.equal(opening.details.amount, '20');
  const action = {
    op: 'card_action' as const,
    id: card.id,
    version: card.updated_at,
    action: 'charge' as const,
    amount: '10',
    date: '2026-03-02'
  };
  await assert.rejects(mutate(env, other, action));
  await assert.rejects(mutate(env, owner, { ...action, amount: '81' }));
  await assert.rejects(mutate(env, owner, { ...action, action: 'repay', amount: '21' }));
  await assert.rejects(mutate(env, owner, { op: 'delete', id: card.id, version: card.updated_at }));
  await assert.rejects(mutate(env, owner, { op: 'delete', id: opening.id }));
  await assert.rejects(
    mutate(env, owner, {
      op: 'save',
      id: card.id,
      version: card.updated_at,
      keep: [],
      item: { ...draft, details: { ...draft.details, debt: '0' } }
    })
  );
  await env.DB.prepare(
    "CREATE TRIGGER reject_credit_entry BEFORE INSERT ON items WHEN json_extract(NEW.details,'$.budget_type')='card_entry' BEGIN SELECT RAISE(ABORT,'test failure'); END"
  ).run();
  await assert.rejects(mutate(env, owner, action));
  await assert.rejects(
    mutate(env, owner, {
      ...create,
      createId: crypto.randomUUID(),
      item: { ...draft, title: 'Failed card' }
    })
  );
  assert.equal(
    (await planner(env.DB, owner.id)).some((i) => i.title === 'Failed card'),
    false
  );
  assert.equal((await planner(env.DB, owner.id)).find((i) => i.id === card.id)?.details.debt, '20');
  await env.DB.prepare('DROP TRIGGER reject_credit_entry').run();
  const race = await Promise.allSettled([mutate(env, owner, action), mutate(env, owner, action)]);
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  items = await planner(env.DB, owner.id);
  card = items.find((i) => i.id === card.id)!;
  assert.equal(card.details.debt, '30.00');
  assert.equal(items.filter((i) => i.details.card_id === card.id).length, 2);
  await mutate(env, owner, { ...action, version: card.updated_at, action: 'repay', amount: '30' });
  items = await planner(env.DB, owner.id);
  card = items.find((i) => i.id === card.id)!;
  assert.equal(card.details.debt, '0.00');
  assert.equal(
    items.find((i) => i.title === 'Debt Repaid' && i.details.card_id === card.id)?.details.direction,
    'transfer'
  );
  await mutate(env, owner, { op: 'delete', id: card.id, version: card.updated_at });
  assert.equal((await planner(env.DB, owner.id)).filter((i) => i.details.card_id === card.id).length, 3);

  const legacyId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at) VALUES(?,?,'budget','Legacy card',NULL,'medium','',0,?,'2020-01-01','2020-01-01')"
  )
    .bind(legacyId, owner.id, JSON.stringify(draft.details))
    .run();
  assert.equal(
    (await planner(env.DB, owner.id)).filter((i) => i.details.card_id === legacyId).length,
    0
  );
  await mutate(env, owner, {
    ...action,
    id: legacyId,
    version: '2020-01-01',
    action: 'repay',
    amount: '20'
  });
  const legacyItems = await planner(env.DB, owner.id);
  assert.equal(legacyItems.filter((i) => i.details.card_id === legacyId).length, 1);
  assert.equal(legacyItems.find((i) => i.details.card_id === legacyId)?.details.direction, 'transfer');
}
