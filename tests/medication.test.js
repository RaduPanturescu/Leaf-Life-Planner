"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { TextEncoder } = require("node:util");
const { medicationValidDate } = require("../public/medication.js");

function harness({ fail = false } = {}) {
  const saved = [], removed = [];
  class Element {
    constructor(tag, className = "", text = "") {
      this.tag = tag; this.className = className; this.textContent = text;
      this.children = []; this.attributes = {}; this.handlers = {};
    }
    append(...children) { this.children.push(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    close() { this.closed = true; this.handlers.close?.(); }
    remove() { this.removed = true; }
  }
  const body = new Element("body");
  function descendants(root) {
    return root.children.flatMap((child) => [child, ...descendants(child)]);
  }
  const context = {
    TextEncoder,
    document: { body, createElement: (tag) => new Element(tag), querySelector: () => null },
    el: (tag, className, text) => new Element(tag, className, text),
    recordInput: (grid, label, name, type, value, required) => {
      const wrapper = new Element("label", "", label), input = new Element(type);
      input.name = name; input.value = value || ""; input.required = !!required;
      input.parentElement = wrapper;
      wrapper.classList = { add: (name) => { wrapper.className = name; } };
      wrapper.append(input); grid.append(wrapper); return input;
    },
    recordButton: (label, action) => {
      const button = new Element("button", "", label); button.handlers.click = action; return button;
    },
    holdButton: (label, action) => {
      const button = new Element("button", "", label); button.handlers.click = action; return button;
    },
    showAppDialog: (dialog) => { dialog.open = true; },
    FormData: class {
      constructor(form) { this.inputs = descendants(form).filter((entry) => entry.name); }
      get(name) { return this.inputs.find((entry) => entry.name === name)?.value; }
    },
    save: async (item) => { saved.push(item); if (fail) throw new Error("Save failed"); },
    remove: async (item) => { removed.push(item); }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/medication.js"), "utf8"), context);
  return { context, body, saved, removed, descendants };
}

test("medication dates validate calendar days without using today's date", () => {
  for (const date of ["1900-01-01", "2000-02-29", "2096-02-29", "9999-12-31"]) assert.equal(medicationValidDate(date), true);
  for (const date of ["", "0000-01-01", "1900-02-29", "2026-02-31", "2026-2-01", "2026-13-01"]) assert.equal(medicationValidDate(date), false);
});

test("editor offers medication fields, saves the range and preserves legacy details", async () => {
  const h = harness();
  const existing = { id: "1", kind: "medication", title: "Old", date: "2020-01-02", priority: "high", completed: true, notes: "note", details: { dosage: "10 mg", doses_per_day: "2" } };
  h.context.openMedication(existing);
  const dialog = h.body.children[0], form = dialog.children[0], nodes = h.descendants(form);
  const field = (name) => nodes.find((node) => node.name === name);
  assert.equal(field("name").placeholder, "Paracetamol");
  assert.equal(field("end_date").value, "2020-01-02");
  assert.equal(field("end_date").parentElement.className, "medication-end-date");
  assert.equal(nodes.some((node) => node.name === "priority" || node.name === "kind"), false);
  assert.ok(nodes.some((node) => node.textContent === "Additional information"));
  field("name").value = " New name ";
  field("end_date").value = "2020-01-05";
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0].title, "New name");
  assert.equal(h.saved[0].date, "2020-01-02");
  assert.equal(h.saved[0].details.end_date, "2020-01-05");
  assert.equal(h.saved[0].details.recurrence, "daily");
  assert.equal(h.saved[0].details.dosage, "10 mg");
  assert.equal(h.saved[0].details.doses_per_day, "2");
  assert.equal(h.saved[0].priority, "high");
  assert.equal(h.saved[0].completed, true);
  assert.equal(dialog.closed, true);
});

test("new ongoing medication saves a blank end date and explains its meaning", async () => {
  const h = harness();
  h.context.openMedication();
  const form = h.body.children[0].children[0], nodes = h.descendants(form);
  const field = (name) => nodes.find((node) => node.name === name);
  assert.ok(nodes.some((node) => node.textContent.includes("ongoing daily reminders")));
  field("name").value = "Example";
  field("start_date").value = "2010-01-01";
  assert.equal(field("end_date").value, "");
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 1);
  assert.equal(h.saved[0].details.end_date, "");
  assert.equal(h.saved[0].details.recurrence, "daily");
});

test("invalid ranges and failed saves leave the editor open", async () => {
  const h = harness({ fail: true });
  h.context.openMedication();
  const dialog = h.body.children[0], form = dialog.children[0], nodes = h.descendants(form);
  const field = (name) => nodes.find((node) => node.name === name);
  const error = nodes.find((node) => node.attributes.role === "alert");
  field("name").value = "Example";
  field("start_date").value = "2020-03-01";
  field("end_date").value = "2020-02-29";
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 0);
  assert.match(error.textContent, /start date/);
  field("end_date").value = "2020-03-02";
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 1);
  assert.equal(error.textContent, "Save failed");
  assert.notEqual(dialog.closed, true);
});

test("validates byte lengths and dose counts before saving", async () => {
  const h = harness();
  h.context.openMedication();
  const form = h.body.children[0].children[0], nodes = h.descendants(form);
  const field = (name) => nodes.find((node) => node.name === name);
  field("name").value = "é".repeat(101);
  field("start_date").value = "2001-01-01";
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 0);
  field("name").value = "Treatment";
  field("doses_per_day").value = "101";
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 0);
  field("doses_per_day").value = "1";
  field("notes").value = "é".repeat(10001);
  await form.handlers.submit({ preventDefault() {} });
  assert.equal(h.saved.length, 0);
});

test("legacy medication deletes via the dedicated editor", async () => {
  const h = harness();
  const existing = { id: "1", title: "Treatment", date: null, details: {} };
  h.context.openMedication(existing);
  const dialog = h.body.children[0], nodes = h.descendants(dialog);
  await nodes.find((node) => node.textContent === "delete medication").handlers.click();
  assert.equal(h.removed[0], existing);
  assert.equal(dialog.closed, true);
});
