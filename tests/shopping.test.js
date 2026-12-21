"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { TextEncoder } = require("node:util");
const { calendarEntries, completableCalendarItems } = require("../public/domain.js");

function harness({ failAt = 0 } = {}) {
  const saves = [], notices = [], requests = [], opens = [], extras = [];
  let attempts = 0, renders = 0;
  class Element {
    constructor(tag, className = "", text = "") {
      this.tag = tag; this.className = className; this.textContent = text;
      this.children = []; this.handlers = {}; this.attributes = {}; this.value = "";
    }
    append(...children) { children.forEach((child) => { child.parent = this; this.children.push(child); }); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this); }
    close() { this.open = false; this.handlers.close?.(); }
    focus() {}
    click() { return this.handlers.click?.({}); }
  }
  const body = new Element("body"), container = new Element("div");
  body.append(container);
  const find = (root, cls) => root.children.flatMap((child) => [
    ...(child.className.split(" ").includes(cls) ? [child] : []), ...find(child, cls)
  ]);
  const context = {
    TextEncoder, console, document: { body, activeElement: null, querySelector: () => null },
    el: (tag, cls, text) => new Element(tag, cls, text),
    $: () => container,
    showAppDialog: (dialog) => { dialog.open = true; },
    animateFromOrigin: () => {},
    state: { items: [], preview: false },
    render: () => { renders++; },
    showNotice: (message) => notices.push(message),
    save: async (item, options) => {
      attempts++;
      if (attempts === failAt) throw new Error("Offline");
      saves.push({ item, options });
      context.state.items.unshift({ ...item, id: `saved-${attempts}` });
      return item;
    },
    api: async (url, options) => { requests.push({ url, options }); return ["one"]; },
    holdButton: (label, callback) => { const button = new Element("button"); button.addEventListener("click", callback); return button; },
    openItem: (item) => opens.push(item), updateItemLabels: () => {},
    renderExtras: (kind) => extras.push(kind),
    form: { elements: { kind: {}, extra_list: {} } }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/shopping.js"), "utf8"), context);
  return { context, body, container, find: (cls) => find(body, cls), saves, notices, requests, opens, extras, get attempts() { return attempts; }, get renders() { return renders; } };
}

function editor(h) {
  h.context.openShoppingList();
  const dialog = h.find("shopping-list-dialog")[0], form = dialog.children[0];
  const fields = h.find("shopping-list-fields")[0];
  return { dialog, form, fields, name: fields.children[0].children[0], rows: h.find("shopping-list-rows")[0], add: h.find("shopping-row-add")[0], error: form.children[2] };
}

function fillRow(row, name, quantity) {
  row.children[0].children[0].value = name;
  row.children[1].children[0].value = quantity;
}

const submit = (form) => form.handlers.submit({ preventDefault() {} });

test("creates a named shopping list with multiple quantities using existing items", async () => {
  const h = harness(), e = editor(h);
  e.name.value = " Groceries ";
  fillRow(e.rows.children[0], " Milk ", " 2 litres ");
  e.add.click();
  fillRow(e.rows.children[1], "Bread", "1");
  await submit(e.form);
  assert.equal(h.saves.length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(h.saves[0])), {
    item: { kind: "shopping", title: "Shopping list", date: null, priority: "medium", notes: "", completed: false, details: { entity_type: "list", list: "Groceries" } },
    options: { renderAfter: false }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(h.saves[1])), {
    item: { kind: "shopping", title: "Milk", date: null, priority: "medium", notes: "", completed: false, details: { list: "Groceries", quantity: "2 litres" } },
    options: { renderAfter: false }
  });
  assert.equal(h.saves[2].item.details.quantity, "1");
  assert.equal(h.renders, 1);
  assert.equal(e.dialog.open, false);
});

test("validates all rows and UTF-8 byte lengths before saving", async () => {
  const h = harness(), e = editor(h);
  e.name.value = "List";
  fillRow(e.rows.children[0], "Milk", "2");
  e.add.click();
  fillRow(e.rows.children[1], " ", "1");
  await submit(e.form);
  assert.match(e.error.textContent, /item name/);
  assert.equal(h.saves.length, 0);
  fillRow(e.rows.children[1], "é".repeat(101), "1");
  await submit(e.form);
  assert.equal(h.saves.length, 0);
  fillRow(e.rows.children[1], "Bread", "1");
  e.name.value = "é".repeat(251);
  await submit(e.form);
  assert.match(e.error.textContent, /list name/);
  assert.equal(h.saves.length, 0);
});

test("partial failure preserves rows and blocks retry when the response may have been lost", async () => {
  const h = harness({ failAt: 3 }), e = editor(h);
  e.name.value = "Groceries";
  fillRow(e.rows.children[0], "Milk", "2");
  e.add.click();
  fillRow(e.rows.children[1], "Bread", "1");
  e.add.click();
  fillRow(e.rows.children[2], "Eggs", "6");
  await submit(e.form);
  assert.equal(h.saves.length, 2);
  assert.equal(e.rows.children.length, 2);
  assert.equal(e.name.readOnly, true);
  assert.match(e.error.textContent, /1 item\(s\) confirmed saved/);
  assert.match(e.error.textContent, /Could not confirm whether "Bread" was saved/);
  assert.match(e.error.textContent, /refresh to check/);
  assert.equal(h.renders, 1);
  await submit(e.form);
  assert.equal(h.attempts, 3);
  assert.deepEqual(h.saves.map(({ item }) => item.title), ["Shopping list", "Milk"]);
  assert.equal(e.dialog.open, true);
});

test("all optional rows can be removed", () => {
  const h = harness(), e = editor(h);
  e.rows.children[0].children[2].click();
  assert.equal(e.rows.children.length, 0);
  e.add.click();
  e.rows.children[0].children[2].click();
  assert.equal(e.rows.children.length, 0);
});

test("an empty list persists as an undated marker, can be opened and deleted", async () => {
  const h = harness(), e = editor(h);
  e.name.value = "Groceries";
  await submit(e.form);
  const marker = h.context.state.items[0];
  assert.equal(marker.details.entity_type, "list");
  assert.equal(marker.date, null);
  assert.equal(calendarEntries([marker], "2026-12-21").length, 0);
  assert.equal(completableCalendarItems([marker], "2026-12-21").length, 0);

  h.context.renderShopping([marker]);
  const board = h.container.children[0].children[0];
  assert.equal(board.children[0].children[0].children[0].textContent, "Groceries");
  assert.equal(board.children[0].children[0].children[1].textContent, "0 left to pick up");
  assert.equal(board.children[1].children.length, 0);
  board.children[0].children[1].children[0].click();
  assert.equal(h.context.form.elements.kind.value, "shopping");
  assert.equal(h.context.form.elements.extra_list.value, "Groceries");
  h.context.api = async (url, options) => {
    h.requests.push({ url, options });
    return ["saved-1"];
  };
  await board.children[0].children[1].children[1].click();
  assert.deepEqual(JSON.parse(h.requests[0].options.body), { ids: ["saved-1"], list: "Groceries" });
  assert.equal(h.context.state.items.length, 0);
});

test("an existing legacy list and its new marker render together and delete together", async () => {
  const h = harness();
  const marker = { id: "marker", kind: "shopping", title: "Shopping list", date: null, details: { entity_type: "list", list: "Groceries" } };
  const item = { id: "one", kind: "shopping", title: "Milk", completed: false, details: { list: "Groceries" } };
  h.context.state.items = [marker, item];
  h.context.renderShopping(h.context.state.items);
  const board = h.container.children[0].children[0];
  assert.equal(board.children[0].children[0].children[1].textContent, "1 left to pick up");
  assert.equal(board.children[1].children.length, 1);
  await board.children[0].children[1].children[1].click();
  assert.deepEqual(JSON.parse(h.requests[0].options.body), { ids: ["marker", "one"], list: "Groceries" });
  assert.deepEqual(h.context.state.items.map((entry) => entry.id), ["marker"]);
});

test("last legacy item can be preserved as an empty list before individual deletion", async () => {
  const h = harness();
  const item = { id: "one", kind: "shopping", title: "Milk", details: { list: "Groceries" } };
  h.context.state.items = [item];
  await h.context.ensureShoppingListBeforeItemRemoval(item);
  assert.equal(h.saves[0].item.details.entity_type, "list");
  assert.equal(h.saves[0].item.details.list, "Groceries");
  await h.context.ensureShoppingListBeforeItemRemoval(item);
  assert.equal(h.saves.length, 1);
});

test("a failed legacy-list preservation aborts item removal with an uncertain-save warning", async () => {
  const h = harness({ failAt: 1 });
  const item = { id: "one", kind: "shopping", title: "Milk", details: {} };
  h.context.state.items = [item];
  await assert.rejects(h.context.ensureShoppingListBeforeItemRemoval(item), /Refresh before trying again/);
  assert.equal(h.context.state.items[0], item);
});

test("new lists cannot silently merge with an existing marker or legacy list", async () => {
  for (const [details, name] of [
    [{ entity_type: "list", list: "Groceries" }, " Groceries "],
    [{ list: "Groceries" }, "Groceries"],
    [{}, "Shopping list"]
  ]) {
    const h = harness();
    h.context.state.items = [{ id: "existing", kind: "shopping", details }];
    const e = editor(h);
    e.name.value = name;
    fillRow(e.rows.children[0], "Milk", "2");
    await submit(e.form);
    assert.match(e.error.textContent, /already exists/i);
    assert.equal(h.saves.length, 0);
    assert.equal(e.dialog.open, true);
    e.name.value = "Another list";
    await submit(e.form);
    assert.equal(h.saves.length, 2);
    assert.equal(e.dialog.open, false);
  }
});

test("an uncertain list-marker save blocks item creation and warns before retry", async () => {
  const h = harness({ failAt: 1 }), e = editor(h);
  e.name.value = "Groceries";
  fillRow(e.rows.children[0], "Milk", "2");
  await submit(e.form);
  assert.match(e.error.textContent, /Could not confirm whether the list was saved/);
  assert.equal(e.rows.children.length, 1);
  await submit(e.form);
  assert.equal(h.attempts, 1);
  assert.equal(h.saves.length, 0);
});

test("saving blocks duplicate submissions and closing until the request finishes", async () => {
  const h = harness(), e = editor(h);
  let resolveSave, calls = 0;
  h.context.save = () => { calls++; return new Promise((resolve) => { resolveSave = resolve; }); };
  e.name.value = "Groceries";
  const pending = submit(e.form);
  assert.equal(e.fields.disabled, true);
  await submit(e.form);
  let prevented = false;
  e.dialog.handlers.cancel({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(calls, 1);
  resolveSave();
  await pending;
  assert.equal(e.dialog.open, false);
});

test("shopping delete all still uses the scoped endpoint and retains changed items", async () => {
  const h = harness();
  const items = [
    { id: "one", title: "Milk", completed: false, details: { list: "Groceries" } },
    { id: "two", title: "Bread", completed: false, details: { list: "Groceries" } }
  ];
  h.context.state.items = items;
  h.context.renderShopping(items);
  const board = h.container.children[0].children[0];
  await board.children[0].children[1].children[1].click();
  assert.equal(h.requests[0].url, "/api/shopping/delete");
  assert.deepEqual(JSON.parse(h.requests[0].options.body), { ids: ["one", "two"], list: "Groceries" });
  assert.deepEqual(h.context.state.items.map((item) => item.id), ["two"]);
  assert.match(h.notices[0], /already changed/);
});

test("board add selects shopping explicitly and edit retains the shopping item", () => {
  const h = harness();
  const item = { id: "one", kind: "shopping", title: "Milk", completed: false, details: { list: "Groceries" } };
  h.context.renderShopping([item]);
  const board = h.container.children[0].children[0];
  h.context.form.elements.kind.value = "event";
  board.children[0].children[1].children[0].click();
  assert.equal(h.context.form.elements.kind.value, "shopping");
  assert.deepEqual(h.extras, ["shopping"]);
  assert.equal(h.context.form.elements.extra_list.value, "Groceries");
  board.children[1].children[0].children[1].click();
  assert.equal(h.opens[1], item);
});
