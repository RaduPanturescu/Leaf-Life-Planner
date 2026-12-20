"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loanCalculate } = require("../public/loans.js");

function details(overrides = {}) {
  return {
    loan_type: "mortgage",
    property_price: "250000",
    down_payment: "50000",
    interest: "0",
    years: "10",
    term_months: "0",
    first_payment_date: "2026-01-31",
    payment_day: "31",
    property_tax_annual: "2400",
    home_insurance_annual: "1200",
    pmi_monthly: "0",
    hoa_monthly: "100",
    maintenance_monthly: "50",
    closing_costs: "8000",
    extra_payment: "0",
    monthly_rent: "0",
    ...overrides
  };
}

test("mortgage schedule splits principal, interest, costs, and payment dates", () => {
  const result = loanCalculate(details(), new Date(2026, 1, 28));
  assert.ok(result);
  assert.equal(result.principal, 200000);
  assert.equal(result.basePayment, 1666.67);
  assert.equal(result.schedule.length, 120);
  assert.equal(result.schedule[0].dateKey, "2026-01-31");
  assert.equal(result.schedule[1].dateKey, "2026-02-28");
  assert.equal(result.schedule[2].dateKey, "2026-03-31");
  assert.equal(result.paymentsMade, 2);
  assert.equal(result.principalPaid, 3333.34);
  assert.equal(result.totalInterest, 0);
  assert.equal(result.monthlyAllIn, 2116.67);
  assert.equal(result.cashToClose, 58000);
});

test("positive rates amortize the loan and extra principal shortens repayment", () => {
  const regular = loanCalculate(details({ interest: "4.5", years: "30" }));
  const extra = loanCalculate(details({ interest: "4.5", years: "30", extra_payment: "200" }));
  assert.ok(regular && extra);
  assert.ok(regular.totalInterest > 0);
  assert.ok(extra.totalInterest < regular.totalInterest);
  assert.ok(extra.schedule.length < regular.schedule.length);
  assert.equal(extra.schedule.at(-1).balance, 0);
});

test("manual paid-payment count overrides date-based progress", () => {
  const result = loanCalculate(details({ payments_made: "4" }), new Date(2026, 1, 1));
  assert.ok(result);
  assert.equal(result.paymentsMade, 4);
  assert.equal(result.explicitPayments, true);
});

test("rental yield is calculated from annual rent", () => {
  const result = loanCalculate(details({ monthly_rent: "2200" }));
  assert.ok(result);
  assert.equal(result.grossYield, 10.56);
});

test("invalid terms, dates, and down payments are rejected", () => {
  assert.equal(loanCalculate(details({ down_payment: "250001" })), null);
  assert.equal(loanCalculate(details({ first_payment_date: "2026-02-31" })), null);
  assert.equal(loanCalculate(details({ interest: "101" })), null);
});
