import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loanCalculate, loanDefaults } from '../src/lib/loans';
import { blank, type Details } from '../src/lib/model';
import { draft } from '../src/lib/server/validation';
import { euro } from '../src/lib/domain';
function details(overrides: Details = {}): Details {
  return {
    loan_type: 'mortgage',
    property_price: '250000',
    down_payment: '50000',
    interest: '0',
    years: '10',
    term_months: '0',
    first_payment_date: '2026-01-31',
    payment_day: '31',
    property_tax_annual: '2400',
    home_insurance_annual: '1200',
    pmi_monthly: '0',
    hoa_monthly: '100',
    maintenance_monthly: '50',
    closing_costs: '8000',
    extra_payment: '0',
    monthly_rent: '0',
    ...overrides
  };
}

test('mortgage schedule splits principal, interest, costs, and payment dates', () => {
  const result = loanCalculate(details(), new Date(2026, 1, 28));
  assert.ok(result);
  assert.equal(result.principal, 200000);
  assert.equal(result.basePayment, 1666.67);
  assert.equal(result.schedule.length, 120);
  assert.equal(result.schedule[0].dateKey, '2026-01-31');
  assert.equal(result.schedule[1].dateKey, '2026-02-28');
  assert.equal(result.schedule[2].dateKey, '2026-03-31');
  assert.equal(result.paymentsMade, 2);
  assert.equal(result.principalPaid, 3333.34);
  assert.equal(result.totalInterest, 0);
  assert.equal(result.monthlyAllIn, 2116.67);
  assert.equal(result.cashToClose, 58000);
});

test('positive rates amortize the loan and extra principal shortens repayment', () => {
  const regular = loanCalculate(details({ interest: '4.5', years: '30' }));
  const extra = loanCalculate(details({ interest: '4.5', years: '30', extra_payment: '200' }));
  assert.ok(regular && extra);
  assert.ok(regular.totalInterest > 0);
  assert.ok(extra.totalInterest < regular.totalInterest);
  assert.ok(extra.schedule.length < regular.schedule.length);
  assert.equal(extra.schedule.at(-1)!.balance, 0);
});

test('manual paid-payment count overrides date-based progress', () => {
  const result = loanCalculate(details({ payments_made: '4' }), new Date(2026, 1, 1));
  assert.ok(result);
  assert.equal(result.paymentsMade, 4);
  assert.equal(result.explicitPayments, true);
});

test('rental yield is calculated from annual rent', () => {
  const result = loanCalculate(details({ monthly_rent: '2200' }));
  assert.ok(result);
  assert.equal(result.grossYield, 10.56);
});

test('invalid terms, dates, and down payments are rejected', () => {
  assert.equal(loanCalculate(details({ down_payment: '250001' })), null);
  assert.equal(loanCalculate(details({ first_payment_date: '2026-02-31' })), null);
  assert.equal(loanCalculate(details({ interest: '101' })), null);
});

test('fractional cents are settled and the first date stays fixed', () => {
  const c = loanCalculate(
    details({
      property_price: '50100',
      years: '1',
      first_payment_date: '2026-01-19',
      payments_made: '0'
    })
  );
  assert.ok(c);
  assert.equal(c.schedule[0].dateKey, '2026-01-19');
  assert.equal(c.schedule[1].dateKey, '2026-02-28');
  assert.equal(c.schedule.at(-1)?.balance, 0);
  assert.equal(c.schedule.at(-1)?.payment, 8.37);
  assert.equal(c.currentBalance, 100);
  assert.equal(c.paymentsMade, 0);
  assert.equal(euro(-120005), '-€1,200.05');
});
test('new and legacy loan details pass the importer and reject invalid fields', () => {
  const old = {
    ...blank('loan'),
    title: 'Old',
    details: { principal: '6000', interest: '0', years: '1.5' }
  };
  assert(draft.safeParse(old).success);
  const current = loanDefaults(old, '2026-01-31');
  assert.equal(current.term_months, '6');
  assert.equal(loanCalculate(current)?.schedule.length, 18);
  for (const loan_type of ['mortgage', 'auto', 'personal'] as const)
    assert(draft.safeParse({ ...old, details: details({ loan_type }) }).success);
  for (const invalid of [
    { property_price: '-5' },
    { loan_type: 'unknown' },
    { down_payment: '250000' },
    { payment_day: '1.1' },
    { term_months: '12' },
    { first_payment_date: '2026-02-29' },
    { monthly_rent: 'NaN' },
    { payments_made: '-1' },
    { extra_payment: '-0.1' },
    { principal: '10' },
    { owner: 'unknown' }
  ])
    assert(!draft.safeParse({ ...old, details: { ...details(), ...invalid } }).success);
});
