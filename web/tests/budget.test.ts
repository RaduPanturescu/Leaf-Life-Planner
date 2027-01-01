import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, type Item, type Details } from '../src/lib/model';
import { calendarEntries, totals } from '../src/lib/domain';
import { draft } from '../src/lib/server/validation';
import {
  cardExpiry,
  categoryLabel,
  customCategory,
  sampleNumber,
  signedCents,
  smoothPath,
  validNickname,
  worthPlot,
  worthSeries
} from '../src/lib/budget';
import { sampleBudgetItems } from '../src/lib/budgetPreview';
import { cardBalance, cardEntry, openingCard } from '../src/lib/credit';
import { isTransaction } from '../src/lib/domain';
import { command } from '../src/lib/server/validation';

function entry(date: string | null, details: Details): Item {
  return {
    ...blank('budget', date),
    title: 'Travel',
    id: crypto.randomUUID(),
    files: [],
    created_at: '',
    updated_at: '',
    details
  };
}
function valid(date: string | null, details: Details, title = 'Travel') {
  return draft.safeParse({ ...blank('budget', date), details, title }).success;
}

test('custom transaction categories are bounded, distinct from presets and included in totals', () => {
  const tx = (category: string): Details => ({
    budget_type: 'transaction',
    amount: '12.50',
    direction: 'expense',
    category
  });
  assert.equal(customCategory('  Books  '), 'custom:Books');
  assert.equal(customCategory('  '), 'other');
  assert.equal(categoryLabel(customCategory('Books')), 'Books');
  assert.equal(categoryLabel('food'), 'Food & dining');
  for (const name of ['Books', 'food', '__proto__', 'constructor', 'é'.repeat(100)])
    assert.ok(valid('2026-03-01', tx(customCategory(name))));
  for (const category of [
    'custom:',
    'custom: padded ',
    'custom:bad\0name',
    'custom:' + 'é'.repeat(101),
    'unknown'
  ])
    assert.ok(!valid('2026-03-01', tx(category)), category);
  const items = [
    'food',
    customCategory('food'),
    customCategory('__proto__'),
    customCategory('Books'),
    customCategory('Books')
  ].map((category) => entry('2026-03-01', tx(category)));
  assert.deepEqual(totals(items, '2026-03').breakdown, {
    food: 1250,
    'custom:food': 1250,
    'custom:__proto__': 1250,
    'custom:Books': 2500
  });
});

test('net worth accepts exact signed cents and rejects malformed or unrelated fields', () => {
  for (const amount of ['0', '+12.02', '-1000000000.00'])
    assert.ok(valid('2026-03-01', { budget_type: 'net_worth', amount }));
  for (const amount of ['', '1e2', '--1', '1.', '-1000000000.01', '-0.123'])
    assert.ok(!valid('2026-03-01', { budget_type: 'net_worth', amount }));
  assert.ok(!valid('2026-02-29', { budget_type: 'net_worth', amount: '1' }));
  assert.ok(!valid('2026-03-01', { budget_type: 'net_worth', amount: '1', direction: 'income' }));
  assert.equal(signedCents('-12.02'), -1202);
  assert.equal(signedCents('+12.02'), 1202);
});
test('starting balance precedes same-day transactions, unrelated entries stay excluded', () => {
  const baseline = entry('2026-01-15', { budget_type: 'net_worth', amount: '-50.25' });
  const tx = (date: string, direction: 'income' | 'expense', amount: string) =>
    entry(date, { budget_type: 'transaction', amount, direction, category: 'other' });
  const items = [
    tx('2026-01-14', 'income', '999'),
    tx('2026-02-01', 'income', '5'),
    tx('2026-01-15', 'income', '100'),
    tx('2026-02-01', 'expense', '20.50'),
    tx('2026-03-01', 'income', '200'),
    entry(null, { budget_type: 'card', debt: '30' }),
    baseline
  ];
  const points = worthSeries(items, baseline, '2026-01-01', '2026-02-28');
  assert.deepEqual(points, [
    { date: '2026-01-15', value: -5025 },
    { date: '2026-01-15', value: 4975 },
    { date: '2026-02-01', value: 3425 },
    { date: '2026-02-28', value: 3425 }
  ]);
  assert.deepEqual(worthSeries(items, baseline, '2026-02-01', '2026-02-28'), [
    { date: '2026-02-01', value: 4975 },
    ...points.slice(2)
  ]);
  assert.deepEqual(worthSeries(items, baseline, '2025-12-01', '2025-12-31'), []);
  const plot = worthPlot(points)!;
  assert.equal(plot.latest.y, 130);
  assert.equal(plot.ticks[3].value, 3425);
  assert.ok(plot.points[0].x < plot.points[1].x);
  assert.deepEqual(
    worthPlot(points.slice(0, 2))!.points.map((p) => p.x),
    [480, 520]
  );
  assert.ok(plot.points.every((p) => Number.isFinite(p.y) && p.y >= 10 && p.y <= 250));
  assert.equal(
    smoothPath([
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 0 }
    ]),
    'M 0 0 C 5 0 5 10 10 10 C 15 10 15 0 20 0'
  );
});
test('validate card metadata, disallow real card numbers and project leap-month reminders', () => {
  const legacy: Details = { budget_type: 'card', debt: '0', limit: '1000' };
  assert.ok(valid(null, legacy));
  const details: Details = { ...legacy, brand: 'revolut', expiry_month: '2028-02' };
  assert.ok(valid(null, details));
  for (const name of ['123', '1234 5678 9012 3456', 'Travel 1-2-3', '42']) {
    assert.equal(validNickname(name), false);
    assert.equal(valid(null, details, name), false);
  }
  assert.match(sampleNumber('Travel'), /^0000 (?:\d{4} ){2}\d{4}$/);
  assert.equal(valid(null, { ...details, brand: 'unknown' as Details['brand'] }), false);
  for (const expiry_month of ['1999-02', '2101-02', '2028-13', '2028-1'])
    assert.equal(valid(null, { ...details, expiry_month }), false);
  const card = entry(null, details);
  assert.equal(cardExpiry(card), '2028-02-29');
  assert.equal(cardExpiry(entry(null, { ...details, expiry_month: '2100-02' })), '2100-02-28');
  const [reminder] = calendarEntries([card], '2028-02-29');
  assert.equal(reminder.title, 'Travel expires');
  assert.equal(reminder.derived, true);
  assert.deepEqual(calendarEntries([entry(null, legacy)], '2028-02-29'), []);
});
test('2026 preview has 108 valid transactions and expected monthly net values', () => {
  const items = sampleBudgetItems();
  assert.equal(items.length, 108);
  for (const i of items) assert.ok(valid(i.date, i.details, i.title));
  assert.deepEqual(
    Array.from({ length: 12 }, (_, i) => totals(items, '2026-' + String(i + 1).padStart(2, '0')).net),
    [200000, 50000, 250000, 100000, 300000, 75000, 220000, 120000, 270000, 90000, 180000, 150000]
  );
});

test('card charges affect spending and net worth while repayments are transfers', () => {
  const card = entry(null, { budget_type: 'card', debt: '20', limit: '100' });
  assert.equal(cardBalance(card, 'charge', '30.25'), '50.25');
  assert.equal(cardBalance(card, 'repay', '20'), '0.00');
  for (const [action, amount] of [
    ['charge', '80.01'],
    ['repay', '20.01'],
    ['repay', '0'],
    ['charge', '-1']
  ] as const)
    assert.throws(() => cardBalance(card, action, amount));
  assert.throws(() => openingCard({ ...card, details: { ...card.details, debt: '101' } }));
  const charge = {
    ...cardEntry(card, 'charge', '30', '2026-03-02'),
    id: crypto.randomUUID(),
    files: [],
    created_at: '',
    updated_at: ''
  };
  const repay = {
    ...cardEntry(card, 'repay', '10', '2026-03-03'),
    id: crypto.randomUUID(),
    files: [],
    created_at: '',
    updated_at: ''
  };
  assert.equal(isTransaction(charge), true);
  assert.equal(isTransaction(repay), false);
  assert.equal(totals([charge, repay], '2026-03').expense, 3000);
  const baseline = entry('2026-03-01', { budget_type: 'net_worth', amount: '100' });
  assert.equal(worthSeries([charge, repay], baseline, '2026-03-01', '2026-03-31').at(-1)?.value, 7000);
  assert.equal(worthSeries([charge], baseline, '2026-03-03', '2026-03-31').at(-1)?.value, 7000);
  assert.equal(
    command.safeParse({ op: 'save', item: cardEntry(card, 'charge', '30', '2026-03-02'), keep: [] })
      .success,
    false
  );
  assert.equal(
    command.safeParse({
      op: 'card_action',
      id: card.id,
      version: 'v',
      action: 'charge',
      amount: '1',
      date: '2026-02-29'
    }).success,
    false
  );
  const repaymentEdit = {
    op: 'card_repayment_edit', id: repay.id, version: 'v', amount: '10', date: '2024-02-29'
  };
  assert.equal(command.safeParse(repaymentEdit).success, true);
  for (const date of ['', '2026-02-29', '2026-13-01', '2026-01-32', 'not-a-date']) {
    assert.equal(command.safeParse({ ...repaymentEdit, date }).success, false);
    assert.equal(command.safeParse({
      op: 'card_action', id: card.id, version: 'v', action: 'repay', amount: '10', date
    }).success, false);
  }
  assert.equal(command.safeParse({ ...repaymentEdit, date: undefined }).success, false);
});
