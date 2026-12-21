"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { budgetNetWorthSeries, budgetSignedCents } = require("../public/budget.js");

function harness(today = [2026, 11, 31]) {
  const pending = [];
  class Element {
    constructor(tag, className = "", textContent = "") {
      Object.assign(this, { tag, className, textContent, children: [], attributes: {}, style: {}, events: {} });
      this.classList = { contains: (name) => this.className.split(" ").includes(name) };
    }
    append(...children) { this.children.push(...children); }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
      if (name === "class") this.className = String(value);
    }
    addEventListener(name, callback) { this.events[name] = callback; }
    focus() { document.activeElement = this; }
    getBoundingClientRect() { return { left: 10, width: 200 }; }
    querySelector(selector) {
      return this.children.flatMap((child) => [
        ...(child.className.split(" ").includes(selector.slice(1)) ? [child] : []),
        ...(child.querySelector ? [child.querySelector(selector)].filter(Boolean) : [])
      ])[0] || null;
    }
  }
  const head = new Element("head");
  const document = {
    head, body: new Element("body"),
    createElement: (tag) => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    getElementById: (id) => head.children.find((child) => child.id === id)
  };
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [...today, 12])); }
  }
  const context = {
    document, Intl, Date: TestDate, queueMicrotask: (callback) => pending.push(callback), budgetNetWorthSeries, budgetSignedCents,
    budgetMoney: (cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" }).format(cents / 100),
    dateKey: (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    el: (tag, className, text) => new Element(tag, className, text),
    budgetButton: (text, action, className = "budget-button") => {
      const button = new Element("button", className, text);
      button.addEventListener("click", action);
      return button;
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/budget-net-worth.js"), "utf8"), context);
  const render = (items, baseline, month = new Date(2026, 11, 1), range = 12) => {
    const panel = new Element("section");
    context.renderBudgetNetWorth({ panel }, items, baseline, month, range);
    return panel;
  };
  return { render, context, document, head, Element, pending };
}

const baseline = { id: 1, date: "2026-12-01", details: { amount: "1000" } };
const transaction = (date, direction, amount) => ({
  kind: "budget", date, details: { budget_type: "transaction", direction, amount }
});

test("late baseline zooms history to December and plots a smooth filled line", () => {
  const { render } = harness();
  const panel = render([transaction("2026-11-15", "income", "900"), transaction("2026-12-15", "income", "200")], baseline);
  const plot = panel.querySelector(".budget-worth-chart");
  const line = panel.querySelector(".budget-worth-line").attributes.d;
  assert.match(line, /^M 6 /);
  assert.match(line, / C /);
  assert.match(line, / 994 /);
  assert.match(plot.attributes["aria-label"], /Dec 2026: €1,200\.00/);
  assert.doesNotMatch(plot.attributes["aria-label"], /Nov|Jan/);
  assert.match(plot.attributes["aria-description"], /smoothed/);
  assert.ok(panel.querySelector(".budget-worth-area"));
  assert.ok(panel.querySelector(".budget-worth-guide"));
  assert.ok(panel.querySelector(".budget-worth-dot"));
  assert.equal(panel.querySelector(".budget-worth-value").textContent, "€1,200.00");
});

test("pointer and keyboard select actual recorded dates without resetting data", () => {
  const { render } = harness();
  const items = [transaction("2026-12-15", "income", "200")];
  const before = JSON.stringify(items);
  const panel = render(items, baseline);
  const plot = panel.querySelector(".budget-worth-chart");
  const value = panel.querySelector(".budget-worth-value");
  assert.equal(panel.querySelector(".sr-only").className, "sr-only");
  const guide = panel.querySelector(".budget-worth-guide");
  assert.equal(guide.attributes.x1, "994");
  plot.events.pointermove({ clientX: 10 });
  assert.equal(value.textContent, "€1,000.00");
  assert.equal(guide.attributes.x1, "6");
  assert.equal(guide.attributes.x2, "1000");
  assert.equal(guide.attributes.y1, guide.attributes.y2);
  assert.equal(`${guide.attributes.y1}px`, panel.querySelector(".budget-worth-selected").style.top);
  assert.match(plot.attributes["aria-valuetext"], /1 December 2026: €1,000\.00/);
  plot.events.pointerdown({ clientX: 110, pointerId: 7 });
  assert.equal(value.textContent, "€1,200.00");
  let prevented = false;
  plot.events.keydown({ key: "Home", preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(value.textContent, "€1,000.00");
  plot.events.keydown({ key: "ArrowRight", preventDefault() {} });
  assert.match(plot.attributes["aria-valuetext"], /15 December 2026/);
  const rerendered = render(items, baseline);
  assert.match(rerendered.querySelector(".budget-worth-chart").attributes["aria-valuetext"], /15 December 2026/);
  assert.equal(JSON.stringify(items), before);
  plot.events.keydown({ key: "End", preventDefault() {} });
  assert.match(plot.attributes["aria-valuetext"], /31 December 2026/);
  plot.events.pointerleave();
  assert.equal(plot.attributes["aria-valuenow"], "2");
});

test("history ends today and excludes future transactions and future months", () => {
  const { render } = harness([2026, 11, 21]);
  const items = [transaction("2026-12-15", "income", "200"), transaction("2026-12-25", "income", "900")];
  const panel = render(items, baseline);
  assert.equal(panel.querySelector(".budget-worth-value").textContent, "€1,200.00");
  assert.match(panel.querySelector(".budget-worth-chart").attributes["aria-valuetext"], /21 December 2026/);
  assert.equal(panel.querySelector(".budget-worth-months").children.at(-1).textContent, "21 Dec 26");
  const previous = render([], { ...baseline, date: "2026-10-01" }, new Date(2026, 10, 1));
  assert.equal(previous.querySelector(".budget-worth-months").children.at(-1).textContent, "30 Nov 26");
  const future = render([], { ...baseline, date: "2026-10-01" }, new Date(2027, 0, 1), 3);
  assert.doesNotMatch(future.querySelector(".budget-worth-chart").attributes["aria-label"], /Jan 2027/);
  const futureOnly = render([], baseline, new Date(2027, 0, 1), 1);
  assert.equal(futureOnly.querySelector(".budget-worth-chart"), null);
});

test("unfiltered history begins at the starting balance, not a flow-chart range", () => {
  const { render } = harness([2026, 11, 21]);
  const panel = render([transaction("2025-03-15", "income", "200")],
    { ...baseline, date: "2025-01-01" }, new Date(2026, 11, 1), null);
  const plot = panel.querySelector(".budget-worth-chart");
  assert.match(plot.attributes["aria-label"], /Jan 2025: €1,000\.00/);
  assert.match(plot.attributes["aria-label"], /Dec 2026: €1,200\.00/);
  assert.equal(panel.querySelector(".budget-worth-months").children[0].textContent, "1 Jan 25");
});

test("axis highlights the selected value and uses balance-sized increments", () => {
  const { render } = harness();
  const panel = render([transaction("2026-12-15", "income", "250")],
    { ...baseline, details: { amount: "3250" } });
  const axis = panel.querySelector(".budget-worth-axis");
  const indicator = panel.querySelector(".budget-axis-indicator");
  const ticks = axis.children.filter((child) => child.className === "budget-axis-tick");
  assert.equal(indicator.textContent, "€3.5K");
  assert.deepEqual(ticks.map((tick) => tick.textContent), ["€2.75K", "€3K", "€3.25K", "€3.5K", "€3.75K", "€4K", "€4.25K"]);
  assert.equal(ticks[3].hidden, true);
  panel.querySelector(".budget-worth-chart").events.keydown({ key: "Home", preventDefault() {} });
  assert.equal(indicator.textContent, "€3.25K");
  assert.equal(ticks[2].hidden, true);
  assert.equal(ticks[3].hidden, false);

  const small = render([], { ...baseline, details: { amount: "500" } });
  assert.deepEqual(small.querySelector(".budget-worth-axis").children
    .filter((child) => child.className === "budget-axis-tick").map((tick) => tick.textContent),
  ["€200", "€300", "€400", "€500", "€600", "€700", "€800"]);
});

test("three increments per side expand to include widely varying history", () => {
  const { render } = harness();
  const panel = render([transaction("2026-12-15", "income", "10000")], baseline);
  const ticks = panel.querySelector(".budget-worth-axis").children.filter((child) => child.className === "budget-axis-tick");
  assert.equal(ticks.length, 7);
  assert.equal(ticks[3].textContent, "€11K");
  assert.equal(ticks[3].hidden, true);
  assert.equal(panel.querySelector(".budget-worth-graphic").style.height, "260px");
  const coordinates = [...panel.querySelector(".budget-worth-line").attributes.d.matchAll(/[MC] [\d.]+ ([\d.]+)/g)].map((match) => Number(match[1]));
  assert.ok(coordinates.every((y) => y >= 10 && y <= 250));
});

test("empty, future and single-day histories remain editable and stable", () => {
  const { render, context } = harness();
  let edited;
  context.openBudgetNetWorthEditor = (item) => { edited = item; };
  const empty = render([], null);
  assert.ok(empty.querySelector(".budget-worth-setup"));
  const future = render([], { ...baseline, date: "2027-01-01" });
  assert.equal(future.querySelector(".budget-worth-chart"), null);
  future.querySelector(".budget-worth-value").events.click();
  assert.equal(edited.date, "2027-01-01");
  const one = render([transaction("2026-12-31", "expense", "50")], { ...baseline, date: "2026-12-31" });
  assert.equal(one.querySelector(".budget-worth-value").textContent, "€950.00");
  assert.equal(one.querySelector(".budget-worth-chart").attributes["aria-valuemax"], "1");
  assert.doesNotMatch(one.querySelector(".budget-worth-line").attributes.d, /NaN|Infinity/);
});

test("starting balance remains visible before transactions on the same day", () => {
  const { render } = harness();
  const panel = render([transaction("2026-12-01", "income", "200")], { ...baseline, details: { amount: "0" } });
  const plot = panel.querySelector(".budget-worth-chart");
  plot.events.keydown({ key: "Home", preventDefault() {} });
  assert.match(plot.attributes["aria-valuetext"], /Start of 1 December 2026: €0\.00/);
  plot.events.keydown({ key: "ArrowRight", preventDefault() {} });
  assert.match(plot.attributes["aria-valuetext"], /1 December 2026: €200\.00/);
});

test("focused keyboard scrubbing survives a dashboard rerender", () => {
  const { render, document, pending } = harness();
  const first = render([transaction("2026-12-15", "income", "200")], baseline);
  const oldPlot = first.querySelector(".budget-worth-chart");
  document.activeElement = oldPlot;
  oldPlot.events.keydown({ key: "Home", preventDefault() {} });
  const next = render([transaction("2026-12-15", "income", "200")], baseline);
  const newPlot = next.querySelector(".budget-worth-chart");
  newPlot.isConnected = true;
  document.activeElement = document.body;
  pending.shift()();
  assert.equal(document.activeElement, newPlot);
  assert.match(newPlot.attributes["aria-valuetext"], /1 December 2026/);
});

test("worth chart CSS removes scrolling and uses the existing theme", () => {
  const css = fs.readFileSync(require.resolve("../public/budget-net-worth.css"), "utf8");
  assert.match(css, /\.budget-worth-viewport\s*\{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.budget-worth-chart\s*\{[^}]*min-width:\s*0/);
  assert.match(css, /var\(--budget-accent\)/);
});
