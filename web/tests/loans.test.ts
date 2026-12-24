import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loanBaseline,
  loanChartBreakdown,
  loanInstallmentUpdate,
  loanOccurrences,
  loanPrepareUpdate,
  loanPaymentEntry,
  loanCalculate,
  loanDefaults
} from '../src/lib/loans';
import { loanWizardValidate, loanWizardPayload, loanWizardStepsFor } from '../src/lib/loans-wizard';
import { blank, type Details, type Item } from '../src/lib/model';
import { command, draft } from '../src/lib/server/validation';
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

test('payment expenses use the actual civil date, exact final cents and loan category', () => {
  const loan = { ...blank('loan'), title: 'Home', details: details({ payments_made: '0' }) };
  const final = loanPaymentEntry(loan, 120, '2026-12-24');
  assert.equal(final.date, '2026-12-24');
  assert.equal(final.details.amount, '1666.27');
  assert.equal(final.details.category, 'housing');
  assert.equal(loanPaymentEntry({ ...loan, details: { ...loan.details, loan_type: 'auto' } }, 1, '2026-12-24').details.category, 'custom:Loans');
  assert.equal(loanPaymentEntry({ ...loan, details: { ...loan.details, loan_type: 'personal' } }, 1, '2026-12-24').details.category, 'custom:Loans');
  const save = { op: 'save', item: loan, id: crypto.randomUUID(), version: 'v', installment: 1, keep: [] };
  assert.equal(command.safeParse(save).success, false);
  assert.equal(command.safeParse({ ...save, paymentDate: '2026-02-30' }).success, false);
  assert.equal(command.safeParse({ ...save, paymentDate: '2026-12-24' }).success, true);
  assert.equal(command.safeParse({ ...save, installment: undefined, paymentDate: '2026-12-24' }).success, false);
});

test('payment expenses enforce budget amount and UTF-8 title limits', () => {
  const loan = {
    ...blank('loan'), title: '🌿'.repeat(50),
    details: { principal: '1000000000', interest: '0', years: '0.083333333333',
      first_payment_date: '2027-01-15', payment_day: '15', payments_made: '0' }
  };
  const entry = loanPaymentEntry(loan, 1, '2026-12-24');
  assert.equal(entry.details.amount, '1000000000.00');
  assert.ok(new TextEncoder().encode(entry.title).length <= 200);
  assert.ok(entry.title.endsWith(' · installment 1'));
  assert.doesNotMatch(entry.title, /\uFFFD/);
  assert.equal(draft.safeParse(entry).success, true);
  assert.throws(
    () => loanPaymentEntry({ ...loan, details: { ...loan.details, principal: '1000000000.01' } }, 1, '2026-12-24'),
    /exceeds the supported budget transaction amount/
  );
});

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

function loan(overrides: Details = {}): Item {
  return {
    ...blank('loan'),
    id: 'loan',
    created_at: '',
    updated_at: '',
    files: [],
    title: 'Flat',
    details: details(overrides)
  };
}
test('starting progress is frozen once and overdue installments remain unpaid until completion', () => {
  const original = loan();
  const baseline = loanBaseline(original, '2026-03-01');
  assert.equal(baseline?.payments_made, '2');
  assert.equal(loanOccurrences([original]).length, 0);
  const current = { ...original, details: baseline! };
  assert.equal(loanBaseline(current, '2029-01-15'), null);
  const rows = loanOccurrences([current]);
  assert.equal(rows[1].completed, true);
  assert.equal(rows[1].date, '2026-02-28');
  assert.equal(rows[2].next, true);
  assert.equal(rows[3].next, false);
  assert.equal(rows[3].completed, false);
  assert.throws(() => loanInstallmentUpdate(current, 2));
  assert.throws(() => loanInstallmentUpdate(current, 4));
  const paid = loanPrepareUpdate(current, { ...current, details: loanInstallmentUpdate(current, 3) }, 3);
  assert.equal(paid.details.payments_made, '3');
  assert.equal(paid.details.history_locked, '1');
  assert.throws(() => loanPrepareUpdate(current, loan({ payments_made: '4' }), 4));
  assert.throws(() => loanPrepareUpdate(current, loan({ payments_made: '4' }), 3));
  assert.throws(() => loanPrepareUpdate(undefined, loan({ payments_made: '121' })));
});
test('correcting paid count to zero cannot unlock existing interest or recurring costs', () => {
  const paid = loan({ payments_made: '2' });
  const corrected = loanPrepareUpdate(paid, loan({ payments_made: '0' }));
  assert.equal(corrected.details.history_locked, '1');
  assert.throws(() => loanPrepareUpdate(corrected, loan({ payments_made: '0', extra_payment: '1' })));
  assert.throws(() =>
    loanPrepareUpdate(corrected, loan({ payments_made: '0', property_tax_annual: '0' }))
  );
  assert.throws(() => loanPrepareUpdate(corrected, loan({ payments_made: '0', interest: '5' })));
  assert.throws(() => loanPrepareUpdate(paid, loan({ payments_made: '' })));
  assert.throws(() => loanPrepareUpdate(loan(), loan({ payment_day: '1' })));
  assert.equal(
    loanPrepareUpdate(corrected, loan({ payments_made: '0', monthly_rent: '3000' })).details
      .monthly_rent,
    '3000'
  );
});
test('chart uses the first unpaid installment and full scheduled principal and interest', () => {
  const c = loanCalculate(details({ interest: '3', payments_made: '2' }))!;
  assert.equal(loanChartBreakdown(c, 'next')?.payment?.number, 3);
  assert.equal(loanChartBreakdown(c, 'full')?.total, c.totalRepaid);
  assert.equal(loanChartBreakdown({ ...c, paymentsMade: c.schedule.length }, 'next'), null);
});
test('wizard keeps personal loans free of stale mortgage fields and rejects imprecise amounts', () => {
  const fields = loanWizardStepsFor('mortgage');
  const personal = loanWizardStepsFor('personal');
  assert.equal(fields.length, 12);
  assert.equal(personal.length, 10);
  const price = fields.find((s) => s.fields.includes('property_price'))!;
  for (const property_price of ['0', '123.123', '12e-3', 'abc', 'Infinity'])
    assert.ok(loanWizardValidate(price, { property_price }));
  for (const property_price of ['1', '1.00', '123.1200', '1e-2', '10e-3'])
    assert.equal(loanWizardValidate(price, { property_price }), '');
  assert.ok(loanWizardValidate(fields[1], { title: '€'.repeat(67) }));
  assert.ok(loanWizardValidate(fields[3], { property_price: '500', down_payment: '500' }));
  const item = loanWizardPayload({
    loan_type: 'personal',
    principal: '6500',
    title: ' Car ',
    property_price: '300000',
    down_payment: '5000',
    monthly_rent: '3000',
    interest: '4',
    years: '3',
    first_payment_date: '2027-01-20',
    payment_day: '20'
  });
  assert.equal(item.details.principal, '6500');
  assert.equal(item.details.monthly_rent, '');
  assert.equal(item.details.payments_made, '0');
  assert.equal(item.title, 'Car');
  assert.ok(draft.safeParse(item).success);
});
