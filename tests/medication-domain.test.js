"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { occursOn, calendarEntries, completableCalendarItems } = require("../public/domain.js");

test("medication reminders occur on every day of their inclusive range", () => {
  const medication = { id: "1", kind: "medication", title: "Treatment", date: "2024-02-28", details: { recurrence: "daily", end_date: "2024-03-01" } };
  for (const date of ["2024-02-28", "2024-02-29", "2024-03-01"]) {
    assert.equal(occursOn(medication, date), true);
    const entries = calendarEntries([medication], date);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].item, medication);
    assert.equal(entries[0].derived, true);
  }
  assert.equal(occursOn(medication, "2024-02-27"), false);
  assert.equal(occursOn(medication, "2024-03-02"), false);
  assert.deepEqual(completableCalendarItems([medication], "2024-02-28"), []);
});

test("legacy medications remain single-day and undated entries stay off the calendar", () => {
  const legacy = { kind: "medication", date: "2020-01-01", details: { dosage: "10 mg" } };
  assert.equal(occursOn(legacy, "2020-01-01"), true);
  assert.equal(occursOn(legacy, "2020-01-02"), false);
  assert.equal(calendarEntries([legacy], "2020-01-01")[0].derived, true);
  assert.deepEqual(completableCalendarItems([legacy], "2020-01-01"), []);
  assert.equal(occursOn({ ...legacy, details: { end_date: "2020-01-10" } }, "2020-01-02"), false);
  assert.equal(occursOn({ ...legacy, date: null }, "2020-01-01"), false);
});

test("a blank end date means an ongoing daily reminder starting on the given date", () => {
  const medication = { kind: "medication", title: "Treatment", date: "1998-12-31", details: { recurrence: "daily", end_date: "" } };
  assert.equal(occursOn(medication, "1998-12-30"), false);
  for (const date of ["1998-12-31", "1999-01-01", "2024-02-29", "9999-12-31"]) {
    assert.equal(occursOn(medication, date), true);
    assert.equal(calendarEntries([medication], date)[0].derived, true);
  }
  assert.deepEqual(completableCalendarItems([medication], "1998-12-31"), []);
  assert.equal(occursOn({ ...medication, details: { recurrence: "daily" } }, "2024-02-29"), true);
});
