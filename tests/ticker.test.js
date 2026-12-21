"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("ticker separates today's open titles and preserves an unchanged animation", () => {
  const ticker = {
    dataset: {}, style: {}, scrollWidth: 960, children: [], updates: 0,
    replaceChildren(...children) { this.children = children; this.updates++; }
  };
  const context = {
    state: { preview: true, items: [
      { title: "Coffee", completed: false },
      { title: "Plan the week", completed: false },
      { title: "Finished", completed: true }
    ] },
    calendarEntries: (items) => items.map((item) => ({ item, title: item.title })),
    dateKey: () => "2026-12-21",
    $: () => ticker,
    el: (_tag, _className, text) => ({ textContent: text }),
    window: { addEventListener() {} }
  };
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf("function renderTicker()"), source.indexOf("let todayRefreshTimer;")), context);
  context.renderTicker();
  assert.deepEqual(ticker.children.map((entry) => entry.textContent), [
    "Preview: loans are saved on this device; other changes are not saved.", "Today: Coffee", "Plan the week"
  ]);
  assert.equal(ticker.style.animationDuration, "20s");
  context.renderTicker();
  assert.equal(ticker.updates, 1);
  context.state.items = [];
  context.renderTicker();
  assert.equal(ticker.children[1].textContent, "Today: Nothing planned");
});
