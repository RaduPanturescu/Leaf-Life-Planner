"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { budgetCents, budgetItemCents, budgetMonthKey, budgetTransactions, budgetTotals, budgetNet } = require("../public/budget.js");

test("amounts are exact euro cents with strict limits", () => {
  for (const [value, expected] of [["0", 0], ["1.2", 120], ["12.05", 1205], ["1000000000", 100000000000]]) {
    assert.equal(budgetCents(value), expected);
  }
  for (const value of ["", "-1", "1.", "1.001", "1e2", "1000000000.01", 5]) {
    assert.equal(budgetCents(value), null);
  }
});

test("legacy amounts remain visible in monthly totals", () => {
  assert.equal(budgetItemCents({ details: { amount: "1e2" } }), 10000);
  assert.equal(budgetItemCents({ details: { amount: "1000000001" } }), 100000000100);
  assert.equal(budgetItemCents({ details: { amount: "1.234" } }), 123);
  assert.equal(budgetItemCents({ details: { budget_type: "transaction", amount: "1e2" } }), null);
});

test("monthly totals include compatible legacy transactions but not cards or other months", () => {
  const entry = (date, details) => ({ kind: "budget", date, details });
  const items = [
    entry("2026-12-01", { budget_type: "transaction", direction: "income", amount: "20", category: "income" }),
    entry("2026-12-02", { direction: "expense", amount: "3.25" }),
    entry("2026-12-03", { budget_type: "transaction", direction: "expense", amount: "1.50", category: "food" }),
    entry("2026-11-30", { direction: "expense", amount: "100" }),
    entry(null, { budget_type: "card", debt: "10", limit: "100" }),
    entry("2026-12-04", { direction: "expense", amount: "bad" }),
    { kind: "todo", date: "2026-12-01", details: { direction: "income", amount: "500" } }
  ];
  assert.equal(budgetTransactions(items).length, 4);
  assert.deepEqual(budgetTotals(items, "2026-12"), { income: 2000, expense: 475, categories: { other: 325, food: 150 } });
  assert.equal(budgetNet(budgetTotals(items, "2026-12")), 1525);
  assert.equal(budgetNet({ income: 1200, expense: 1450 }), -250);
  assert.equal(budgetMonthKey(new Date(2026, 0, 1)), "2026-01");
});
