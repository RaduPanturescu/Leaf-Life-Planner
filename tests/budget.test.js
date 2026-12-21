"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { budgetCents, budgetSignedCents, budgetItemCents, budgetMonthKey, budgetTransactions, budgetTotals, budgetNet, budgetSmoothPath, budgetPillFrames, budgetNetWorthSeries, budgetRollDirection } = require("../public/budget.js");

test("amounts are exact euro cents with strict limits", () => {
  for (const [value, expected] of [["0", 0], ["1.2", 120], ["12.05", 1205], ["1000000000", 100000000000]]) {
    assert.equal(budgetCents(value), expected);
  }
  for (const value of ["", "-1", "1.", "1.001", "1e2", "1000000000.01", 5]) {
    assert.equal(budgetCents(value), null);
  }
});

test("net worth uses the starting balance and only transactions from its date", () => {
  const baseline = { date: "2026-01-15", details: { budget_type: "net_worth", amount: "-50.25" } };
  const transaction = (date, direction, amount) => ({ kind: "budget", date, details: { budget_type: "transaction", direction, amount } });
  const items = [transaction("2026-01-14", "income", "999"), transaction("2026-01-15", "income", "100"),
    transaction("2026-02-01", "expense", "20.50"), transaction("2026-02-01", "income", "5"),
    transaction("2026-03-01", "income", "200"), { kind: "budget", details: { budget_type: "card", debt: "30" } }];
  assert.deepEqual(budgetNetWorthSeries(items, baseline, "2026-01-01", "2026-02-28"), [
    { date: "2026-01-15", value: -5025 }, { date: "2026-01-15", value: 4975 },
    { date: "2026-02-01", value: 3425 }, { date: "2026-02-28", value: 3425 }
  ]);
  assert.deepEqual(budgetNetWorthSeries(items, baseline, "2026-02-01", "2026-02-28"), [
    { date: "2026-02-01", value: 4975 }, { date: "2026-02-01", value: 3425 }, { date: "2026-02-28", value: 3425 }
  ]);
  assert.deepEqual(budgetNetWorthSeries(items, baseline, "2025-12-01", "2025-12-31"), []);
  assert.equal(budgetSignedCents("+12.50"), 1250);
  assert.equal(budgetSignedCents("-12.50"), -1250);
  assert.equal(budgetSignedCents("-1000000000.01"), null);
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

test("transaction changes roll in the direction of their effect on net", () => {
  assert.equal(budgetRollDirection(15000, 10000, 5000, 0), 1);
  assert.equal(budgetRollDirection(5000, 10000, 5000, 0), -1);
  assert.equal(budgetRollDirection(10000, 5000, 0, 5000), 1);
  assert.equal(budgetRollDirection(5000, 10000, 0, 5000), -1);
  assert.equal(budgetRollDirection(10000, 10000, 5000, 4000), 1);
});

test("smoothed flow line passes through every monthly value", () => {
  assert.equal(budgetSmoothPath([]), "");
  assert.equal(budgetSmoothPath([[0, 0], [10, 10], [20, 0]]),
    "M 0 0 C 5 0 5 10 10 10 C 15 10 15 0 20 0");
});

test("pill stretches toward the destination before the trailing edge catches up", () => {
  assert.deepEqual(budgetPillFrames({ left: 0, width: 40 }, { left: 80, width: 50 }), [
    { left: "0px", width: "40px", offset: 0 },
    { left: "0px", width: "130px", offset: .48 },
    { left: "80px", width: "50px", offset: 1 }
  ]);
  assert.deepEqual(budgetPillFrames({ left: 80, width: 50 }, { left: 0, width: 40 })[1],
    { left: "0px", width: "130px", offset: .48 });
});
