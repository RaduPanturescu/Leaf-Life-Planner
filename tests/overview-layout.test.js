"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("overview headings keep the selected date and put Calendar below the month", () => {
  const html = fs.readFileSync(require.resolve("../public/index.html"), "utf8");
  assert.match(html, /<h2 id="month-title"><\/h2><p class="eyebrow">CALENDAR<\/p>/);
  assert.doesNotMatch(html, />DAY VIEW</);
  assert.match(html, /<h3 id="day-title">Today<\/h3>/);
  assert.match(html, /id="day-subtitle"/);
});

test("day section labels lead their divider lines", () => {
  const css = fs.readFileSync(require.resolve("../public/styles.css"), "utf8");
  assert.match(css, /\.day-section-title\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.day-section-title::after\s*\{[^}]*border-top:/);
  assert.match(css, /\.day-section-title \+ \.day-entry\s*\{[^}]*border-top:\s*0/);
});
