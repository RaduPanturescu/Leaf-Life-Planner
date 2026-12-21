"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { dateKey, parseDate, mortgagePayment, occursOn, documentOccurrences, calendarEntries, calendarGroup, completableCalendarItems, upcomingTasks, priorityAppearance } = require("../public/domain.js");

test("upcoming task count includes only open tasks due within seven days", () => {
  const task = (kind, date, completed = false) => ({ kind, date, completed });
  const items = [task("todo", "2026-12-21"), task("todo", "2026-12-27"), task("todo", "2026-12-28"), task("todo", "2026-12-20"), task("todo", "2026-12-22", true), task("event", "2026-12-22"), task("todo", null)];
  assert.equal(upcomingTasks(items, new Date(2026, 11, 21)).length, 2);
});

test("calendar filters group categories consistently with their colours", () => {
  assert.equal(calendarGroup("event"), "event");
  assert.equal(calendarGroup("anniversary"), "anniversary");
  for (const kind of ["todo", "shopping"]) assert.equal(calendarGroup(kind), "todo");
  for (const kind of ["document", "vehicle", "medication", "pet", "budget", "loan"]) assert.equal(calendarGroup(kind), "admin");
});

test("calendar completion selects open, directly completable items in the requested period", () => {
  const entry = (id, kind, date, details = {}, completed = false) => ({ id, kind, date, details, completed });
  const items = [
    entry("task", "todo", "2026-12-21"),
    entry("event", "event", "2026-12-21"),
    entry("shopping", "shopping", "2026-12-31"),
    entry("next", "todo", "2027-01-01"),
    entry("done", "todo", "2026-12-21", {}, true),
    entry("birthday", "anniversary", "2026-12-21"),
    entry("document", "document", "2026-12-21", { entity_type: "record" }),
    entry("transaction", "budget", "2026-12-21", { budget_type: "transaction" }),
    entry("undated", "todo", null)
  ];
  assert.deepEqual(completableCalendarItems(items, "2026-12-21").map((item) => item.id), ["task", "event"]);
  assert.deepEqual(completableCalendarItems(items, "2026-12-01", "2026-12-31").map((item) => item.id), ["task", "event", "shopping"]);
});

test("budget entries never appear in or get cleared from the calendar", () => {
  const entries = [
    { kind: "budget", date: "2026-12-21", details: { budget_type: "transaction", direction: "expense", amount: "5" } },
    { kind: "budget", date: "2026-12-21", details: { budget_type: "transaction", direction: "income", amount: "10" } },
    { kind: "budget", date: "2026-12-21", details: { direction: "expense", amount: "2" } }
  ];
  assert.ok(entries.every((item) => !occursOn(item, "2026-12-21")));
  assert.deepEqual(calendarEntries(entries, "2026-12-21"), []);
  assert.deepEqual(completableCalendarItems(entries, "2026-12-21"), []);
});

test("card expiry appears only on the last day of the expiry month", () => {
  const card = { kind: "budget", title: "Travel card", date: null, details: { budget_type: "card", expiry_month: "2028-02" } };
  assert.deepEqual(calendarEntries([card], "2028-02-28"), []);
  const entries = calendarEntries([card], "2028-02-29");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, "Travel card expires");
  assert.equal(entries[0].derived, true);
  assert.deepEqual(calendarEntries([card], "2028-03-01"), []);
  assert.deepEqual(completableCalendarItems([card], "2028-02-29"), []);
  for (const expiry_month of ["", "2028-13", "0000-02", "2028-2", null]) {
    assert.deepEqual(calendarEntries([{ ...card, details: { ...card.details, expiry_month } }], "2028-02-29"), []);
  }
  assert.equal(calendarEntries([{ ...card, details: { ...card.details, expiry_month: "2027-02" } }], "2027-02-28").length, 1);
  assert.equal(calendarEntries([{ ...card, details: { budget_type: "card" } }], "2028-02-29").length, 0);
});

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
