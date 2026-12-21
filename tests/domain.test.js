"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { dateKey, parseDate, mortgagePayment, occursOn, documentOccurrences, calendarEntries, priorityAppearance } = require("../public/domain.js");

test("mortgage estimates fixed-rate monthly payments", () => {
  assert.ok(Math.abs(mortgagePayment(200000, 3, 25) - 948.4226277) < 0.001);
  assert.equal(mortgagePayment(120000, 0, 10), 1000);
  assert.equal(mortgagePayment(0, 3, 25), null);
});

test("records stay off the calendar except document expiry and advance reminder", () => {
  const record = { kind: "document", title: "Passport", date: null, details: { entity_type: "record", expiry_date: "2027-01-05", reminder_days: "10" } };
  assert.deepEqual(documentOccurrences(record).map((entry) => entry.date), ["2027-01-05", "2026-12-26"]);
  assert.equal(occursOn(record, "2027-01-05"), false);
  assert.equal(calendarEntries([record], "2026-12-26")[0].title, "Passport renewal reminder");
  assert.equal(calendarEntries([record], "2027-01-05")[0].title, "Passport expires");
  assert.equal(calendarEntries([record], "2027-01-04").length, 0);
  record.details.reminder_days = "0";
  assert.equal(documentOccurrences(record).length, 1);
});

test("local calendar dates round-trip", () => {
  assert.equal(dateKey(parseDate("2026-12-20")), "2026-12-20");
});

test("high priority becomes imminent within seven days, including overdue items", () => {
  const item = { priority: "high", completed: false };
  assert.deepEqual(priorityAppearance(item, "2027-01-02", "2026-12-26"), { priority: "high", imminent: true });
  assert.equal(priorityAppearance(item, "2027-01-03", "2026-12-26").imminent, false);
  assert.equal(priorityAppearance(item, "2026-12-01", "2026-12-26").imminent, true);
  assert.equal(priorityAppearance({ ...item, completed: true }, "2026-12-26", "2026-12-26").imminent, false);
  assert.equal(priorityAppearance({ priority: "medium" }, "2026-12-26", "2026-12-26").imminent, false);
});

test("anniversaries recur yearly with a February 28 leap-day fallback", () => {
  const item = { kind: "anniversary", date: "2020-02-29" };
  assert.equal(occursOn(item, "2019-02-28"), false);
  assert.equal(occursOn(item, "2024-02-29"), true);
  assert.equal(occursOn(item, "2025-02-28"), true);
  assert.equal(occursOn(item, "2025-03-01"), false);
  assert.equal(occursOn({ kind: "event", date: "2020-02-29" }, "2025-02-28"), false);
});
