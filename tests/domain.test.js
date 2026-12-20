"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { dateKey, parseDate, mortgagePayment, occursOn } = require("../public/domain.js");

test("mortgage estimates fixed-rate monthly payments", () => {
  assert.ok(Math.abs(mortgagePayment(200000, 3, 25) - 948.4226277) < 0.001);
  assert.equal(mortgagePayment(120000, 0, 10), 1000);
  assert.equal(mortgagePayment(0, 3, 25), null);
});

test("local calendar dates round-trip", () => {
  assert.equal(dateKey(parseDate("2026-12-20")), "2026-12-20");
});

test("anniversaries recur yearly with a February 28 leap-day fallback", () => {
  const item = { kind: "anniversary", date: "2020-02-29" };
  assert.equal(occursOn(item, "2019-02-28"), false);
  assert.equal(occursOn(item, "2024-02-29"), true);
  assert.equal(occursOn(item, "2025-02-28"), true);
  assert.equal(occursOn(item, "2025-03-01"), false);
  assert.equal(occursOn({ kind: "event", date: "2020-02-29" }, "2025-02-28"), false);
});
