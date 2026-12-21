"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { sampleBudgetItems } = require("../public/preview-budget.js");
const { budgetCents, budgetTotals, budgetNet } = require("../public/budget.js");

test("preview includes varied, valid income and spending for each month of 2026", () => {
  const items = sampleBudgetItems();
  assert.equal(items.length, 108);
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
  const expected = [2000, 500, 2500, 1000, 3000, 750, 2200, 1200, 2700, 900, 1800, 1500];
  for (let month = 1; month <= 12; month++) {
    const key = `2026-${String(month).padStart(2, "0")}`;
    const entries = items.filter((item) => item.date.startsWith(key));
    assert.equal(entries.length, 9);
    assert.ok(entries.some((item) => item.details.direction === "income"));
    assert.ok(entries.some((item) => item.details.direction === "expense"));
    assert.ok(entries.every((item) => budgetCents(item.details.amount) > 0));
    assert.equal(budgetNet(budgetTotals(items, key)), expected[month - 1] * 100);
  }
});
