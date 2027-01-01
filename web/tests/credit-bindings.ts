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

  const historyId = crypto.randomUUID();
  await mutate(env, owner, {
    ...create,
    createId: historyId,
    item: {
      ...draft,
      title: 'History card',
      details: { ...draft.details, debt: '80' }
    }
  });
  const snapshot = () => planner(env.DB, owner.id);
  const historyCard = async () => (await snapshot()).find((i) => i.id === historyId)!;
  const change = async (action: 'repay' | 'charge', amount: string) => {
    const card = await historyCard();
    await mutate(env, owner, {
      ...actionTemplate,
      id: card.id,
      version: card.updated_at,
      action,
      amount
    });
  };
  const actionTemplate = { ...action, date: '2026-03-01' };
  await change('repay', '30');
  let history = await snapshot();
  let repayment = history.find(
    (i) => i.details.card_id === historyId && i.details.direction === 'transfer'
  )!;
  await change('repay', '40');
  await change('charge', '40');
  const edit = {
    op: 'card_repayment_edit' as const,
    id: repayment.id,
    version: repayment.updated_at,
    amount: '41',
    date: '2024-01-02'
  };
  const createdAt = repayment.created_at;
  await mutate(env, owner, { ...edit, amount: '30', date: '2028-01-01' });
  repayment = (await snapshot()).find((i) => i.id === repayment.id)!;
  assert.equal(repayment.date, '2028-01-01');
  assert.equal(repayment.created_at, createdAt);
  assert.equal((await historyCard()).details.debt, '50.00');
  edit.version = repayment.updated_at;
  await assert.rejects(mutate(env, other, edit));
  // Later repayment limits the edit, despite the later charge and current debt.
  await assert.rejects(mutate(env, owner, edit));
  await assert.rejects(mutate(env, owner, { ...edit, amount: '0' }));
  // Limit history is not available, so lowering an older repayment is unsafe.
  await assert.rejects(mutate(env, owner, { ...edit, amount: '20' }), /later card activity/);
  await env.DB.prepare(
    "CREATE TRIGGER reject_repayment_edit BEFORE UPDATE ON items WHEN json_extract(OLD.details,'$.direction')='transfer' BEGIN SELECT RAISE(ABORT,'test failure'); END"
  ).run();
  await assert.rejects(mutate(env, owner, { ...edit, amount: '31' }));
  assert.equal((await historyCard()).details.debt, '50.00');
  assert.equal((await snapshot()).find((i) => i.id === repayment.id)!.date, '2028-01-01');
  await env.DB.prepare('DROP TRIGGER reject_repayment_edit').run();
  const charge = (await snapshot()).find(
    (i) =>
      i.details.card_id === historyId && i.details.direction === 'expense' && i.details.amount === '40'
  )!;
  const chargeDetails = JSON.stringify(charge.details);
  let injected = false;
  const db = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          if (!injected) {
            injected = true;
            await target
              .prepare('UPDATE items SET details=? WHERE owner=? AND id=?')
              .bind(JSON.stringify({ ...charge.details, amount: '41' }), owner.id, charge.id)
              .run();
          }
          return target.batch(statements);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  await assert.rejects(mutate({ ...env, DB: db }, owner, { ...edit, amount: '31' }));
  assert.equal((await historyCard()).details.debt, '50.00');
  assert.equal((await snapshot()).find((i) => i.id === repayment.id)!.details.amount, '30');
  await env.DB.prepare('UPDATE items SET details=? WHERE owner=? AND id=?')
    .bind(chargeDetails, owner.id, charge.id)
    .run();
  const openingHistory = (await snapshot()).find(
    (i) => i.details.card_id === historyId && i.details.amount === '80'
  )!;
  let olderInjected = false;
  const olderDb = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          if (!olderInjected) {
            olderInjected = true;
            await target
              .prepare('UPDATE items SET date=? WHERE owner=? AND id=?')
              .bind('2099-01-02', owner.id, openingHistory.id)
              .run();
          }
          return target.batch(statements);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  await assert.rejects(mutate({ ...env, DB: olderDb }, owner, { ...edit, amount: '31' }));
  assert.equal((await historyCard()).details.debt, '50.00');
  await env.DB.prepare('UPDATE items SET date=? WHERE owner=? AND id=?')
    .bind(openingHistory.date, owner.id, openingHistory.id)
    .run();
  let targetInjected = false;
  const targetDb = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          if (!targetInjected) {
            targetInjected = true;
            await target
              .prepare('UPDATE items SET date=? WHERE owner=? AND id=?')
              .bind('2026-03-05', owner.id, repayment.id)
              .run();
          }
          return target.batch(statements);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  await assert.rejects(mutate({ ...env, DB: targetDb }, owner, { ...edit, amount: '31' }));
  assert.equal((await historyCard()).details.debt, '50.00');
  assert.equal((await snapshot()).find((i) => i.id === repayment.id)!.date, '2026-03-05');
  await env.DB.prepare('UPDATE items SET date=? WHERE owner=? AND id=?')
    .bind('2028-01-01', owner.id, repayment.id)
    .run();
  const injectedId = crypto.randomUUID();
  let insertInjected = false;
  const insertDb = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          if (!insertInjected) {
            insertInjected = true;
            await target
              .prepare(
                `INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
             VALUES(?,?,'budget','Injected charge','2026-03-01','medium','',0,?,'2099-01-01','2099-01-01')`
              )
              .bind(injectedId, owner.id, chargeDetails)
              .run();
          }
          return target.batch(statements);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  await assert.rejects(mutate({ ...env, DB: insertDb }, owner, { ...edit, amount: '31' }));
  assert.equal((await historyCard()).details.debt, '50.00');
  await env.DB.prepare('DELETE FROM items WHERE owner=? AND id=?').bind(owner.id, injectedId).run();
  const edits = await Promise.allSettled([
    mutate(env, owner, { ...edit, amount: '31' }),
    mutate(env, owner, { ...edit, amount: '32' })
  ]);
  assert.equal(edits.filter((r) => r.status === 'fulfilled').length, 1);
  history = await snapshot();
  repayment = history.find((i) => i.id === repayment.id)!;
  assert.equal(repayment.date, '2024-01-02');
  const resultCard = history.find((i) => i.id === historyId)!;
  assert.equal(Number(resultCard.details.debt), 80 - Number(repayment.details.amount));
  await assert.rejects(mutate(env, owner, edit));
  // A subsequent repayment consumes the additional headroom.
  await change('repay', '5');
  await mutate(env, owner, { ...edit, version: repayment.updated_at, amount: '35' });
  assert.equal((await historyCard()).details.debt, '40.00');

  history = await snapshot();
  repayment = history.find((i) => i.id === repayment.id)!;
  const beforeRace = history.find((i) => i.id === historyId)!;
  const competing = await Promise.allSettled([
    mutate(env, owner, { ...edit, version: repayment.updated_at, amount: '36' }),
    mutate(env, owner, {
      ...actionTemplate,
      id: historyId,
      version: beforeRace.updated_at,
      action: 'repay',
      amount: '5'
    })
  ]);
  assert.ok(competing.some((r) => r.status === 'fulfilled'));
  history = await snapshot();
  const finalDebt = Number(history.find((i) => i.id === historyId)!.details.debt);
  const firstRepayment = Number(history.find((i) => i.id === repayment.id)!.details.amount);
  const lastPaid = competing[1].status === 'fulfilled' ? 5 : 0;
  assert.equal(finalDebt, 75 - firstRepayment - lastPaid);

  const safeId = crypto.randomUUID();
  await mutate(env, owner, {
    ...create,
    createId: safeId,
    item: {
      ...draft,
      title: 'Unchanged limit card',
      details: {
        ...draft.details,
        debt: '80'
      }
    }
  });
  let safeCard = (await snapshot()).find((i) => i.id === safeId)!;
  await mutate(env, owner, {
    ...actionTemplate,
    id: safeId,
    version: safeCard.updated_at,
    action: 'repay',
    amount: '30'
  });
  let safeEntry = (await snapshot()).find(
    (i) => i.details.card_id === safeId && i.details.direction === 'transfer'
  )!;
  await mutate(env, owner, {
    op: 'card_repayment_edit',
    id: safeEntry.id,
    version: safeEntry.updated_at,
    amount: '25',
    date: '2026-04-04'
  });
  safeEntry = (await snapshot()).find((i) => i.id === safeEntry.id)!;
  assert.equal(safeEntry.date, '2026-04-04');
  await mutate(env, owner, {
    op: 'card_repayment_edit',
    id: safeEntry.id,
    version: safeEntry.updated_at,
    amount: '20',
    date: '2026-01-01'
  });
  safeCard = (await snapshot()).find((i) => i.id === safeId)!;
  safeEntry = (await snapshot()).find((i) => i.id === safeEntry.id)!;
  assert.equal(safeEntry.date, '2026-01-01');
  await mutate(env, owner, {
    op: 'save',
    id: safeId,
    version: safeCard.updated_at,
    item: {
      ...draft,
      title: safeCard.title,
      details: { ...draft.details, debt: safeCard.details.debt, limit: '90' }
    },
    keep: []
  });
  await assert.rejects(
    mutate(env, owner, {
      op: 'card_repayment_edit',
      id: safeEntry.id,
      version: safeEntry.updated_at,
      amount: '19',
      date: '2026-01-02'
    }),
    /later card activity/
  );

  const peakId = crypto.randomUUID();
  await mutate(env, owner, {
    ...create,
    createId: peakId,
    item: { ...draft, title: 'Historical peak card', details: { ...draft.details, debt: '80' } }
  });
  const peakChange = async (action: 'repay' | 'charge', amount: string) => {
    const card = (await snapshot()).find((i) => i.id === peakId)!;
    await mutate(env, owner, {
      ...actionTemplate,
      id: peakId,
      version: card.updated_at,
      action,
      amount
    });
  };
  await peakChange('repay', '30');
  const peakEntry = (await snapshot()).find(
    (i) => i.details.card_id === peakId && i.details.direction === 'transfer'
  )!;
  await peakChange('charge', '50'); // Debt reached the limit of 100.
  await peakChange('repay', '50'); // Current debt is 50.
  await assert.rejects(
    mutate(env, owner, {
      op: 'card_repayment_edit',
      id: peakEntry.id,
      version: peakEntry.updated_at,
      amount: '20',
      date: '2026-01-02'
    }),
    /later card activity/
  );
  assert.equal((await snapshot()).find((i) => i.id === peakId)!.details.debt, '50.00');
  const peakCard = (await snapshot()).find((i) => i.id === peakId)!;
  await mutate(env, owner, {
    op: 'save',
    id: peakId,
    version: peakCard.updated_at,
    item: {
      ...draft,
      title: peakCard.title,
      details: { ...draft.details, debt: '50.00', limit: '120' }
    },
    keep: []
  });
  await assert.rejects(
    mutate(env, owner, {
      op: 'card_repayment_edit',
      id: peakEntry.id,
      version: peakEntry.updated_at,
      amount: '20',
      date: '2026-01-02'
    }),
    /later card activity/
  );

  const orphan = legacyItems.find((i) => i.details.card_id === legacyId)!;
  const legacyCard = legacyItems.find((i) => i.id === legacyId)!;
  await mutate(env, owner, { op: 'delete', id: legacyId, version: legacyCard.updated_at });
  await assert.rejects(
    mutate(env, owner, {
      op: 'card_repayment_edit',
      id: orphan.id,
      version: orphan.updated_at,
      amount: '10',
      date: '2026-01-02'
    })
  );

  const largeId = crypto.randomUUID();
  await mutate(env, owner, {
    ...create,
    createId: largeId,
    item: { ...draft, title: 'Large history card', details: { ...draft.details, debt: '80' } }
  });
  let largeCard = (await snapshot()).find((i) => i.id === largeId)!;
  await mutate(env, owner, {
    ...actionTemplate,
    id: largeId,
    version: largeCard.updated_at,
    action: 'repay',
    amount: '30'
  });
  let largeEntry = (await snapshot()).find(
    (i) => i.details.card_id === largeId && i.details.direction === 'transfer'
  )!;
  const padding = 'x'.repeat(4000);
  const count = 700;
  await env.DB.prepare(
    `WITH RECURSIVE seq(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM seq WHERE x<?)
     INSERT INTO items(id,owner,kind,title,date,priority,notes,completed,details,created_at,updated_at)
     SELECT printf('synthetic-%04d-%s',x,?),?,'budget','Synthetic','2026-03-01','medium','',0,
       json_object('budget_type','card_entry','card_id',?,'amount','1','direction',
         CASE WHEN x%2=1 THEN 'expense' ELSE 'transfer' END,'padding',?),
       printf('2030-01-01T00:%02d:%02d.000Z',x/60,x%60),
       printf('2030-01-01T00:%02d:%02d.000Z',x/60,x%60) FROM seq`
  )
    .bind(count, largeId, owner.id, largeId, padding)
    .run();
  assert.ok(count * padding.length > 2 * 1024 * 1024);
  let maxBound = 0;
  let pages = 0;
  const measuredDb = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'prepare')
        return (sql: string) => {
          if (sql.includes("SELECT id,created_at,json_extract(details,'$.amount')")) pages++;
          const statement = target.prepare(sql);
          return new Proxy(statement, {
            get(prepared, field) {
              if (field === 'bind')
                return (...values: unknown[]) => {
                  for (const value of values)
                    if (typeof value === 'string')
                      maxBound = Math.max(maxBound, new TextEncoder().encode(value).length);
                  return prepared.bind(...values);
                };
              const value = Reflect.get(prepared, field, prepared);
              return typeof value === 'function' ? value.bind(prepared) : value;
            }
          });
        };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  await mutate({ ...env, DB: measuredDb }, owner, {
    op: 'card_repayment_edit',
    id: largeEntry.id,
    version: largeEntry.updated_at,
    amount: '31',
    date: '2026-03-01'
  });
  assert.ok(pages >= 3);
  assert.ok(maxBound < 1_000_000, `Largest bound value was ${maxBound} bytes`);
  largeCard = (await snapshot()).find((i) => i.id === largeId)!;
  largeEntry = (await snapshot()).find((i) => i.id === largeEntry.id)!;
  assert.equal(largeCard.details.debt, '49.00');
  let pageRace = false;
  const pageDb = new Proxy(env.DB, {
    get(target, key) {
      if (key === 'prepare')
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.includes("SELECT id,created_at,json_extract(details,'$.amount')")) return statement;
          return new Proxy(statement, {
            get(prepared, field) {
              if (field === 'bind')
                return (...values: unknown[]) => {
                  const bound = prepared.bind(...values);
                  return new Proxy(bound, {
                    get(query, method) {
                      if (method === 'all')
                        return async () => {
                          const result = await query.all();
                          if (!pageRace) {
                            pageRace = true;
                            await target
                              .prepare('UPDATE items SET date=? WHERE owner=? AND id=?')
                              .bind('2026-04-01', owner.id, `synthetic-0001-${largeId}`)
                              .run();
                          }
                          return result;
                        };
                      const value = Reflect.get(query, method, query);
                      return typeof value === 'function' ? value.bind(query) : value;
                    }
                  });
                };
              const value = Reflect.get(prepared, field, prepared);
              return typeof value === 'function' ? value.bind(prepared) : value;
            }
          });
        };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  await assert.rejects(
    mutate({ ...env, DB: pageDb }, owner, {
      op: 'card_repayment_edit',
      id: largeEntry.id,
      version: largeEntry.updated_at,
      amount: '32',
      date: '2026-03-02'
    })
  );
  assert.equal((await snapshot()).find((i) => i.id === largeId)!.details.debt, '49.00');
  assert.equal((await snapshot()).find((i) => i.id === largeEntry.id)!.details.amount, '31');
}
