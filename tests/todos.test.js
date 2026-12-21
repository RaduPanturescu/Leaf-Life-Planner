"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { dateKey, parseDate } = require("../public/domain.js");

function harness({ reduced = false, reject = false } = {}) {
  let focused = null;
  const notices = [], saves = [], timers = [];
  class Element {
    constructor(tag, className = "", text) {
      this.tag = tag; this.className = className; this.textContent = text || "";
      this.children = []; this.attributes = {}; this.dataset = {}; this.handlers = {};
      this.style = { setProperty(name, value) { this[name] = value; } };
      this.hidden = false; this.disabled = false;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    focus() { focused = this; }
    getBoundingClientRect() { return { left: 10, top: 20, width: 40, height: 20 }; }
    remove() { this.removed = true; }
    querySelector(selector) { return all(this, selector)[0] || null; }
    async click(event = {}) { return this.handlers.click?.({ detail: 1, clientX: 55, clientY: 66, ...event }); }
  }
  function all(root, selector) {
    return root.children.flatMap((child) => [
      ...(selector.startsWith(".") && child.className.split(" ").includes(selector.slice(1)) ? [child] : []),
      ...all(child, selector)
    ]);
  }
  const body = new Element("body"), container = new Element("div");
  body.append(container);
  const context = {
    dateKey, parseDate, console,
    el: (tag, name, text) => new Element(tag, name, text),
    document: {
      body,
      querySelector: (selector) => selector === "#list-items" ? container : null,
      querySelectorAll: (selector) => all(body, selector)
    },
    window: { matchMedia: () => ({ matches: reduced }) },
    setTimeout: (callback) => { timers.push(callback); },
    editItem: () => {},
    showNotice: (message) => notices.push(message),
    save: async (item) => {
      saves.push(item);
      if (reject) throw new Error("Save failed");
      container.replaceChildren(context.todoRow(item, true));
      return item;
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/todos.js"), "utf8"), context);
  return { context, body, container, notices, saves, timers, get focused() { return focused; } };
}

const item = (id, date, completed = false) => ({ id, title: id, date, completed, details: {} });

test("day-view tasks show only their date while the list keeps its details", () => {
  const { context } = harness();
  const task = { ...item("task", "2026-12-21", true), details: { list: "Personal" } };
  const day = context.todoRow(task, false);
  const list = context.todoRow(task, true);
  assert.equal(day.children[1].children[1].textContent, "Monday, 21 December 2026");
  assert.match(list.children[1].children[1].textContent, /Personal · Completed/);
  assert.equal(day.children[0].attributes["aria-pressed"], "true");
});

test("groups today, sorted future including empty tomorrow, overdue, undated and completed", () => {
  const { context } = harness();
  const groups = context.todoGroups([
    item("later", "2027-01-03"), item("today", "2026-12-31"), item("earlier", "2027-01-02"),
    item("old", "2026-12-29"), item("undated", null), item("invalid", "2026-02-31"),
    item("done", "2027-01-01", true)
  ], new Date(2026, 11, 31, 23, 59));
  assert.equal(groups.tomorrow, "2027-01-01");
  assert.deepEqual([...groups.future.keys()], ["2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.equal(groups.future.get("2027-01-01").length, 0);
  assert.equal(groups.today[0].id, "today");
  assert.equal(groups.overdue.get("2026-12-29")[0].id, "old");
  assert.deepEqual(Array.from(groups.undated, (x) => x.id), ["undated", "invalid"]);
  assert.equal(groups.completed[0].id, "done");
});

test("list shows no future message, and keeps overdue, undated and completed visible", () => {
  const { context, container } = harness();
  context.renderTodos([item("old", "2000-01-01"), item("undated", null), item("done", null, true)]);
  assert.equal(container.children[0].children[0].textContent, "Today");
  assert.equal(container.children[1].textContent, "No other to-dos.");
  assert.match(container.children[2].children[0].textContent, /^Overdue/);
  assert.equal(container.children[3].children[0].textContent, "No date");
  assert.equal(container.children[4].children[0].textContent, "Completed (1)");
  assert.equal(container.children[4].open, true);
  container.children[4].open = false;
  container.children[4].handlers.toggle();
  context.renderTodos([item("done", null, true)]);
  assert.equal(container.children[2].open, false);
});

test("checkbox completes immediately, shows a checkmark, and celebrates only after success", async () => {
  const h = harness();
  const row = h.context.todoRow(item("task", null), true);
  h.container.append(row);
  const [check] = row.children;
  await check.click();
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0].completed, true);
  assert.equal(h.container.children[0].children[0].className, "todo-check checked");
  assert.equal(h.container.children[0].children[0].textContent, "✓");
  const burst = h.body.children[1];
  assert.equal(burst.style.left, "55px");
  assert.equal(burst.style.top, "66px");
  assert.equal(burst.children.length, 32);
  h.timers[0]();
  assert.equal(burst.removed, true);
  await h.container.children[0].children[0].click();
  assert.equal(h.saves[1].completed, false);
  assert.equal(h.body.children.length, 2);
});

test("keyboard completion restores focus, and reduced motion suppresses confetti", async () => {
  const h = harness({ reduced: true });
  const row = h.context.todoRow(item("task", null), false);
  h.container.append(row);
  await row.children[0].click({ detail: 0 });
  assert.equal(h.focused, h.container.children[0].children[0]);
  assert.equal(h.body.children.length, 1);
});

test("save failure leaves the checkbox retryable without confetti", async () => {
  const h = harness({ reject: true });
  const row = h.context.todoRow(item("task", null), false);
  h.container.append(row);
  await row.children[0].click();
  assert.equal(row.children[0].disabled, false);
  assert.equal(h.notices[0], "Save failed");
  assert.equal(h.body.children.length, 1);
});
