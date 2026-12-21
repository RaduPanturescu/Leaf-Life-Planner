"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function dashboard(items) {
  class Element {
    constructor(tag, className = "", textContent = "") {
      Object.assign(this, { tag, className, textContent, children: [], attributes: {}, dataset: {}, style: {}, events: {} });
      this.classList = {
        add: (value) => { this.className += ` ${value}`; },
        toggle: (value, enabled) => {
          const classes = this.className.split(" ").filter((name) => name && name !== value);
          if (enabled) classes.push(value);
          this.className = classes.join(" ");
        }
      };
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = value; if (name === "class") this.className = value; }
    addEventListener(name, callback) { this.events[name] = callback; }
    querySelectorAll(selector) {
      const name = selector.slice(1);
      return this.children.flatMap((child) => [
        ...(child.className?.split(" ").includes(name) ? [child] : []),
        ...(child.querySelectorAll ? child.querySelectorAll(selector) : [])
      ]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }
  const container = new Element("div");
  const context = {
    Intl, state: { items, user: {} }, reducedMotion: { matches: true },
    dateKey: (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    document: {
      querySelector: (selector) => selector === "#list-items" ? container : null,
      createElementNS: (namespace, tag) => new Element(tag)
    },
    BudgetCards: { create: () => new Element("div") },
    el: (tag, className, text) => new Element(tag, className, text)
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/budget-net-worth.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/budget.js"), "utf8"), context);
  vm.runInContext("budgetMonth = new Date(2026, 11, 1); renderBudget();", context);
  return container;
}

test("monthly chart defaults to twelve months and plots actual signed totals", () => {
  const item = (date, direction, amount) => ({ kind: "budget", date, title: direction, details: { budget_type: "transaction", direction, amount } });
  const container = dashboard([item("2026-09-10", "income", "20"), item("2026-09-11", "expense", "50")]);
  const chart = container.querySelector(".budget-chart");
  const columns = chart.querySelectorAll(".budget-chart-column");
  assert.equal(container.querySelector(".budget-flow-panel").children[0].children.length, 2);
  assert.equal(container.querySelectorAll(".budget-legend-toggle").length, 3);
  assert.equal(columns.length, 12);
  assert.equal(chart.dataset.range, "12");
  assert.equal(columns[8].children[1].children[1].textContent, "Sep 26");
  assert.match(columns[8].attributes["aria-label"], /income €20\.00, spending €50\.00, net -€30\.00/);
  assert.equal(columns[8].querySelector(".budget-bar-income").style.height, "20%");
  assert.equal(columns[8].querySelector(".budget-bar-expense").style.height, "50%");
  assert.equal(columns[8].querySelector(".budget-bar-income").style.bottom, "50%");
  assert.equal(columns[8].querySelector(".budget-bar-expense").style.top, "50%");
  assert.equal(columns[8].querySelector(".budget-bar-net"), null);
  assert.match(container.querySelector(".budget-net-line").className, /is-hidden/);
  assert.equal(container.querySelector(".budget-legend-net").attributes["aria-pressed"], "false");
  assert.equal(container.querySelector(".budget-legend-net").attributes["aria-label"], "Show net series");
  const path = container.querySelector(".budget-net-line").children[0].attributes.d;
  assert.match(path, /^M \S+ 80 C /);
  assert.match(path, / 128(?: |$)/);
  assert.equal(columns[0].querySelector(".budget-bar-income").style.height, "0%");
});

test("net card flips between monthly net and current net worth", () => {
  const date = (offset) => {
    const now = new Date();
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  };
  const item = (day, direction, amount) => ({ kind: "budget", date: day, details: { budget_type: "transaction", direction, amount } });
  const baseline = { kind: "budget", date: date(-3), details: { budget_type: "net_worth", amount: "1000" } };
  const container = dashboard([baseline, item(date(-4), "income", "999"), item(date(-2), "income", "200"),
    item(date(0), "expense", "50"), item(date(1), "income", "500")]);
  let card = container.querySelector(".budget-net-flip");
  assert.equal(card.tag, "button");
  assert.equal(card.attributes["aria-pressed"], "false");
  assert.equal(card.querySelector(".budget-net-front").children[2].textContent,
    new Date().getFullYear() === 2026 && new Date().getMonth() === 11 ? "This month" : "December 2026");
  assert.equal(card.querySelector(".budget-net-back").children[1].textContent, "€1,150.00");
  assert.equal(card.querySelector(".budget-net-back").children[2].textContent, "As of today");
  card.events.click();
  assert.equal(card.attributes["aria-pressed"], "true");
  assert.match(card.attributes["aria-label"], /Total net worth €1,150\.00/);
  assert.match(card.querySelector(".budget-net-flipper").className, /is-flipped/);
  container.querySelector(".budget-month-nav").children[0].events.click();
  card = container.querySelector(".budget-net-flip");
  assert.equal(card.attributes["aria-pressed"], "true");
  assert.equal(card.querySelector(".budget-net-back").children[1].textContent, "€1,150.00");
  card.events.click();
  assert.equal(card.attributes["aria-pressed"], "false");
});

test("net card does not invent a starting net worth", () => {
  const container = dashboard([]);
  const card = container.querySelector(".budget-net-flip");
  card.events.click();
  assert.match(card.attributes["aria-label"], /Not set/);
  assert.match(card.querySelector(".budget-net-back").children[2].textContent, /starting value/);
});

test("range and legend controls retain their behaviour and accessible state", () => {
  const container = dashboard([]);
  const ranges = container.querySelectorAll(".budget-range-button");
  assert.deepEqual(ranges.map((button) => button.attributes["aria-pressed"]), ["false", "false", "true"]);
  ranges[0].events.click();
  assert.equal(container.querySelectorAll(".budget-chart-column").length, 3);
  assert.equal(container.querySelectorAll(".budget-range-button")[0].attributes["aria-pressed"], "true");
  const income = container.querySelector(".budget-legend-income");
  income.events.click();
  assert.equal(income.attributes["aria-pressed"], "false");
  assert.equal(income.attributes["aria-label"], "Show income series");
  assert.ok(container.querySelectorAll(".budget-bar-income").every((bar) => bar.hidden));
  income.events.click();
  assert.ok(container.querySelectorAll(".budget-bar-income").every((bar) => !bar.hidden));
  const net = container.querySelector(".budget-legend-net");
  const indicator = container.querySelector(".budget-flow-axis").querySelector(".budget-axis-indicator");
  assert.equal(indicator.hidden, true);
  net.events.click();
  assert.equal(net.attributes["aria-pressed"], "true");
  assert.equal(indicator.hidden, false);
  assert.equal(indicator.textContent, "€0");
  assert.equal(indicator.style.top, "50%");
  assert.doesNotMatch(container.querySelector(".budget-net-line").className, /is-hidden/);
  container.querySelectorAll(".budget-range-button")[1].events.click();
  assert.equal(container.querySelectorAll(".budget-chart-column").length, 6);
  assert.equal(container.querySelector(".budget-legend-net").attributes["aria-pressed"], "true");
  assert.doesNotMatch(container.querySelector(".budget-net-line").className, /is-hidden/);
  container.querySelector(".budget-legend-net").events.click();
  assert.match(container.querySelector(".budget-net-line").className, /is-hidden/);
  assert.equal(container.querySelector(".budget-axis-indicator").hidden, true);
});

test("monthly net indicator stays aligned with the scaled chart line", () => {
  const item = (direction, amount) => ({
    kind: "budget", date: "2026-12-10",
    details: { budget_type: "transaction", direction, amount }
  });
  const container = dashboard([item("income", "5000"), item("expense", "1250")]);
  const marker = container.querySelector(".budget-flow-axis").querySelector(".budget-axis-indicator");
  assert.equal(marker.style.top, "12.5%");
  assert.match(container.querySelector(".budget-net-line").children[0].attributes.d, / 20$/);
});

test("spending categories show the top three and can expand and collapse", () => {
  const items = [["food", "10"], ["housing", "40"], ["transport", "30"], ["bills", "20"]]
    .map(([category, amount]) => ({
      kind: "budget", date: "2026-12-01",
      details: { budget_type: "transaction", direction: "expense", category, amount }
    }));
  const container = dashboard(items);
  const rows = container.querySelectorAll(".budget-category");
  assert.deepEqual(rows.map((row) => row.children[0].children[0].textContent),
    ["Housing", "Transport", "Bills", "Food & dining"]);
  assert.equal(rows[3].hidden, true);
  const button = container.querySelector(".budget-category-toggle");
  assert.equal(button.attributes["aria-expanded"], "false");
  button.events.click();
  assert.equal(rows[3].hidden, false);
  assert.equal(button.attributes["aria-expanded"], "true");
  container.querySelectorAll(".budget-range-button")[0].events.click();
  assert.equal(container.querySelectorAll(".budget-category")[3].hidden, false);
  container.querySelector(".budget-category-toggle").events.click();
  assert.equal(container.querySelectorAll(".budget-category")[3].hidden, true);
});

test("chart switches between monthly flow and an accessible net worth history", () => {
  const baseline = { kind: "budget", date: "2026-01-01", details: { budget_type: "net_worth", amount: "1000" } };
  const income = { kind: "budget", date: "2026-02-05", details: { budget_type: "transaction", direction: "income", amount: "200" } };
  const container = dashboard([baseline, income]);
  let panes = container.querySelectorAll(".budget-chart-pane");
  assert.equal(panes[0].attributes["aria-hidden"], "false");
  assert.equal(panes[1].attributes["aria-hidden"], "true");
  assert.equal(panes[1].inert, true);
  container.querySelectorAll(".budget-chart-switch-button")[1].events.click();
  assert.equal(container.querySelectorAll(".budget-range-button").length, 0);
  panes = container.querySelectorAll(".budget-chart-pane");
  assert.equal(panes[0].attributes["aria-hidden"], "true");
  assert.equal(panes[0].inert, true);
  assert.equal(panes[1].attributes["aria-hidden"], "false");
  assert.equal(container.querySelector(".budget-worth-summary").children[0].textContent, "€1,200.00");
  assert.equal(container.querySelector(".budget-worth-value").tag, "button");
  assert.match(container.querySelector(".budget-worth-value").attributes["aria-label"], /Edit starting net worth/);
  assert.equal(container.querySelector(".budget-worth-setup"), null);
  assert.match(container.querySelector(".budget-worth-chart").attributes["aria-label"], /Jan 2026: €1,000.00; Feb 2026: €1,200.00/);
  assert.ok(container.querySelector(".budget-worth-line"));
  assert.equal(container.querySelectorAll(".budget-worth-axis").length, 1);
  assert.equal(container.querySelectorAll(".budget-chart-switch-button")[1].attributes["aria-pressed"], "true");
  container.querySelectorAll(".budget-chart-switch-button")[0].events.click();
  assert.equal(container.querySelectorAll(".budget-chart-column").length, 12);
});

test("starting value remains editable when outside the selected period", () => {
  const baseline = { kind: "budget", date: "2027-01-01", details: { budget_type: "net_worth", amount: "-50" } };
  const container = dashboard([baseline]);
  container.querySelectorAll(".budget-chart-switch-button")[1].events.click();
  assert.equal(container.querySelector(".budget-worth-value").textContent, "-€50.00");
  assert.match(container.querySelector(".budget-worth-summary").children[1].textContent, /Starting value on 2027-01-01/);
  assert.equal(container.querySelector(".budget-worth-chart"), null);
});

test("recent transactions collapse and show the selected month", () => {
  const container = dashboard([]);
  let panel = container.querySelector(".budget-recent-panel");
  assert.equal(panel.children[0].children[0].children[1].textContent, "December 2026");
  let toggle = panel.children[0].children[1];
  assert.equal(toggle.attributes["aria-expanded"], "true");
  toggle.events.click();
  assert.equal(panel.querySelector(".budget-recent-content").hidden, true);
  assert.equal(toggle.attributes["aria-expanded"], "false");
  container.querySelectorAll(".budget-range-button")[0].events.click();
  panel = container.querySelector(".budget-recent-panel");
  toggle = panel.children[0].children[1];
  assert.equal(panel.querySelector(".budget-recent-content").hidden, true);
  toggle.events.click();
  assert.equal(panel.querySelector(".budget-recent-content").hidden, false);
  container.querySelector(".budget-month-nav").children[0].events.click();
  assert.equal(container.querySelector(".budget-recent-panel").children[0].children[0].children[1].textContent, "November 2026");
});

test("plot geometry stays responsive without horizontal scrolling", () => {
  const css = fs.readFileSync(require.resolve("../public/budget.css"), "utf8");
  assert.match(css, /\.budget-chart-column\s*\{[^}]*grid-template-rows:\s*260px auto/);
  assert.doesNotMatch(css, /\.budget-bars::before/);
  assert.match(css, /\.budget-chart-column small\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.budget-chart-viewport\s*\{[^}]*overflow:\s*hidden/);
  assert.doesNotMatch(css, /\.budget-chart\[data-range="12"\]\s*\{[^}]*min-width:/);
  assert.match(css, /\[data-theme="dark"\] \.budget-range-button\.is-active\s*\{[^}]*color:/);
});
