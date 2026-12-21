"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function harness(item, options = {}) {
  class Element {
    constructor(tag, name = "", text = "") {
      this.tag = tag; this.className = name; this.textContent = text; this.children = [];
      this.attributes = {}; this.handlers = {}; this.classList = {
        add() {}, remove() {}, toggle: (key, active) => { this[key] = active; }
      };
    }
    append(...children) { children.forEach((child) => { child.parent = this; this.children.push(child); }); }
    prepend(child) { child.parent = this; this.children.unshift(child); }
    replaceWith(child) {
      const parent = this.parent, index = parent.children.indexOf(this);
      parent.children[index] = child; child.parent = parent; this.parent = null;
    }
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); }
    get firstChild() { return this.children[0]; }
    get lastChild() { return this.children[this.children.length - 1]; }
    get childElementCount() { return this.children.length; }
    setAttribute(key, value) { this.attributes[key] = value; }
    getAttribute(key) { return this.attributes[key] || null; }
    removeAttribute(key) { delete this.attributes[key]; }
    addEventListener(key, callback) { (this.handlers[key] ||= []).push(callback); }
    removeEventListener(key, callback) { this.handlers[key] = (this.handlers[key] || []).filter((handler) => handler !== callback); }
    async fire(key) { for (const callback of [...(this.handlers[key] || [])]) await callback({ preventDefault() {} }); }
    focus() { focused = this; }
    querySelector(selector) {
      if (selector === "h2, .loan-dialog-heading") return this.children.find((child) => child.tag === "h2") || null;
      return null;
    }
  }
  let focused, saved, removed;
  const dialog = new Element("dialog"), editor = new Element("form");
  editor.append(new Element("h2", "", "Edit"));
  dialog.append(editor);
  dialog.close = () => dialog.fire("close");
  const context = {
    document: { createElement: (tag) => new Element(tag) },
    el: (tag, name, text) => new Element(tag, name, text),
    names: { anniversary: "Anniversaries", todo: "To-do lists", vehicle: "Vehicles" },
    recordPhotoPattern: /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
    anniversaryName: (entry) => entry.details.person || entry.title,
    parseDate: (date) => new Date(`${date}T12:00:00`),
    state: { items: [item, ...(options.items || [])], editing: item },
    save: async (value) => { saved = value; return options.save ? options.save(value) : value; },
    remove: async (value) => { if (options.remove) await options.remove(value); removed = value; },
    holdButton: (label, action) => {
      const button = new Element("button", "showcase-delete", label);
      button.addEventListener("click", action);
      return button;
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/showcase.js"), "utf8"), context);
  context.mountItemShowcase(dialog, editor, item, options);
  const shell = dialog.children[0], panel = shell.children[0];
  const find = (root, predicate) => {
    if (predicate(root)) return root;
    for (const child of root.children) { const result = find(child, predicate); if (result) return result; }
    return null;
  };
  return { dialog, editor, shell, panel, find, get focused() { return focused; }, get saved() { return saved; }, get removed() { return removed; } };
}

test("anniversary showcase presents name, photo, and details with edit and back", async () => {
  const photo = "data:image/png;base64,AAAA";
  const h = harness({ id: "1", kind: "anniversary", title: "Birthday", date: "2000-05-01", notes: "Friend", details: { person: "Alex", photo, gift_ideas: "Books" } });
  assert.equal(h.find(h.panel, (node) => node.tag === "h2").textContent, "Alex");
  assert.equal(h.find(h.panel, (node) => node.tag === "img").src, photo);
  assert.ok(h.find(h.panel, (node) => node.textContent === "Birthday"));
  assert.ok(h.find(h.panel, (node) => node.textContent === "Books"));
  assert.ok(h.find(h.panel, (node) => node.textContent === "Friend"));
  const edit = h.find(h.panel, (node) => node.textContent === "Edit");
  await edit.fire("click");
  assert.equal(h.panel.inert, true);
  assert.equal(h.editor.inert, false);
  assert.equal(h.focused.textContent, "← Back to details");
  await h.focused.fire("click");
  assert.equal(h.editor.inert, true);
  assert.equal(h.focused, edit);
  await h.dialog.close();
  assert.equal(h.dialog.children[0], h.editor);
  assert.equal(h.editor.inert, false);
});

test("completion and deletion use existing save and remove lifecycle", async () => {
  const h = harness({ id: "2", kind: "todo", title: "Task", date: null, priority: "high", notes: "", completed: false, details: { list: "Home" } });
  const complete = h.find(h.panel, (node) => node.textContent === "Mark complete");
  await complete.fire("click");
  assert.equal(h.saved.completed, true);
  assert.equal(h.saved.details.list, "Home");
  assert.equal(complete.textContent, "Mark incomplete");
  assert.ok(h.find(h.panel, (node) => node.textContent === "Completed"));
  await h.find(h.panel, (node) => node.className === "showcase-delete").fire("click");
  assert.equal(h.removed.id, "2");
});

test("record activities display their parent, notes and valid photos, and can be completed", async () => {
  const photo = "data:image/jpeg;base64,AAAA";
  const h = harness({
    id: "activity", kind: "vehicle", title: "Service", date: "2026-12-01",
    priority: "high", completed: false, notes: "Oil change",
    details: { entity_type: "activity", parent_id: "car", activity_type: "maintenance", receipts: [photo, "https://example.test/image"] }
  }, { parent: { title: "My car" } });
  assert.ok(h.find(h.panel, (node) => node.textContent === "Vehicles · My car"));
  assert.ok(h.find(h.panel, (node) => node.textContent === "Oil change"));
  assert.equal(h.find(h.panel, (node) => node.tag === "img").src, photo);
  assert.equal(h.find(h.panel, (node) => node.className === "showcase-gallery").children.length, 1);
  await h.find(h.panel, (node) => node.textContent === "Mark complete").fire("click");
  assert.equal(h.saved.details.parent_id, "car");
  assert.equal(h.saved.completed, true);
});

test("vehicle showcase labels the saved make as Brand", () => {
  const h = harness({ id: "car", kind: "vehicle", title: "Car", details: { entity_type: "record", make: "Peugeot" } });
  assert.ok(h.find(h.panel, (node) => node.textContent === "Brand"));
  assert.ok(h.find(h.panel, (node) => node.textContent === "Peugeot"));
});

test("record deletion is blocked while linked activities exist", async () => {
  const h = harness({ id: "car", kind: "vehicle", title: "Car", details: { entity_type: "record" } },
    { items: [{ details: { entity_type: "activity", parent_id: "car" } }] });
  assert.equal(h.find(h.panel, (node) => node.textContent === "Mark complete"), null);
  await h.find(h.panel, (node) => node.className === "showcase-delete").fire("click");
  assert.match(h.find(h.panel, (node) => node.className === "error showcase-error").textContent, /elements first/);
  assert.equal(h.removed, undefined);
});

test("document showcase omits disabled reminders but shows configured reminders", () => {
  const item = { id: "doc", kind: "document", title: "Passport", details: { entity_type: "record", expiry_date: "2028-01-01", reminder_days: "0" } };
  const disabled = harness(item);
  assert.equal(disabled.find(disabled.panel, (node) => node.textContent === "Reminder days before expiry"), null);
  const configured = harness({ ...item, details: { ...item.details, reminder_days: "30" } });
  assert.ok(configured.find(configured.panel, (node) => node.textContent === "Reminder days before expiry"));
});

test("failed operations remain retryable and editor cannot return while busy", async () => {
  let busy = true;
  const h = harness({ id: "1", kind: "todo", title: "Task", details: {}, completed: false }, {
    isEditorBusy: () => busy,
    save: async () => { throw new Error("Save failed"); },
    remove: async () => { throw new Error("Delete failed"); }
  });
  const complete = h.find(h.panel, (node) => node.textContent === "Mark complete");
  await complete.fire("click");
  assert.equal(complete.disabled, false);
  assert.equal(complete.textContent, "Mark complete");
  assert.match(h.find(h.panel, (node) => node.className === "error showcase-error").textContent, /Save failed/);
  await h.find(h.panel, (node) => node.className === "showcase-delete").fire("click");
  assert.match(h.find(h.panel, (node) => node.className === "error showcase-error").textContent, /Delete failed/);
  await h.find(h.panel, (node) => node.textContent === "Edit").fire("click");
  const back = h.focused;
  await back.fire("click");
  assert.equal(h.editor.inert, false);
  busy = false;
  await back.fire("click");
  assert.equal(h.editor.inert, true);
});

test("calendar and list routing opens the appropriate existing-item showcase editor", () => {
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  const routing = source.slice(source.indexOf("function editItem("), source.indexOf("function calendarRow("));
  const calls = [];
  const parent = { id: "parent", kind: "pet", details: { entity_type: "record" } };
  const context = {
    state: { items: [parent] },
    openAnniversary: (item) => calls.push(["anniversary", item]),
    openMedication: (item) => calls.push(["medication", item]),
    openLoanEditor: (item) => calls.push(["loan", item]),
    openRecord: (kind, item) => calls.push(["record", item]),
    openRecordActivity: (record, item) => calls.push(["activity", item, record]),
    openItem: (item) => calls.push(["item", item]),
    showNotice: () => calls.push(["missing"])
  };
  vm.createContext(context);
  vm.runInContext(routing, context);
  for (const kind of ["event", "todo", "shopping", "anniversary", "medication", "loan"]) context.editItem({ kind, details: {} });
  context.editItem(parent);
  context.editItem({ kind: "pet", details: { entity_type: "activity", parent_id: "parent" } });
  context.editItem({ kind: "pet", details: { entity_type: "activity", parent_id: "missing" } });
  assert.deepEqual(calls.map((call) => call[0]), ["item", "item", "item", "anniversary", "medication", "loan", "record", "activity", "missing"]);
  assert.equal(calls[7][2], parent);
});
