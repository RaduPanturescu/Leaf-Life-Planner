"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const cards = require("../public/budget-cards.js");

class Element {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attributes: {}, style: {}, events: {}, className: "", textContent: "" });
    this.classList = {
      add: (value) => { this.className += ` ${value}`; },
      remove: (...values) => { this.className = this.className.split(" ").filter((name) => !values.includes(name)).join(" "); }
    };
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.events[name] = callback; }
  setPointerCapture() {}
  query(className) {
    if (this.className.split(" ").includes(className)) return this;
    for (const child of this.children) {
      const result = child.query(className);
      if (result) return result;
    }
    return null;
  }
}
global.document = { createElement: (tag) => new Element(tag) };
global.matchMedia = () => ({ matches: true });

test("card metadata validation and legacy editor compatibility", () => {
  for (const name of ["My Visa", "Card 2", "Alice"]) assert.equal(cards.validateName(name), true);
  for (const name of ["", "123", "Card 123", "4111 1111 1111 1111", "Card 4111-1111-1111-1111"]) assert.equal(cards.validateName(name), false);
  const form = (data) => ({ get: (name) => data[name] });
  assert.deepEqual(cards.readEditorFields(form({ brand: "visa", expiry_month: "02", expiry_year: "2030" })),
    { brand: "visa", expiry_month: "2030-02" });
  assert.deepEqual(cards.readEditorFields(form({ brand: "revolut" })), { brand: "revolut" });
  for (const value of [
    { brand: "other" }, { brand: "visa", expiry_month: "00", expiry_year: "2030" },
    { brand: "visa", expiry_month: "13", expiry_year: "2030" },
    { brand: "visa", expiry_month: "01" }, { brand: "visa", expiry_month: "01", expiry_year: "2101" }
  ]) assert.throws(() => cards.readEditorFields(form(value)));
  const fields = new Element("div");
  cards.appendEditorFields(fields, {}, true);
  assert.equal(fields.children[1].children[0].required, false);
  const newFields = new Element("div");
  cards.appendEditorFields(newFields, {}, false);
  assert.equal(newFields.children[1].children[0].required, true);
  const existingFields = new Element("div");
  cards.appendEditorFields(existingFields, { expiry_month: "2030-02" }, true);
  assert.equal(existingFields.children[1].children[0].value, "02");
  assert.equal(existingFields.children[2].children[0].value, "2030");
});

test("carousel shows sample data, navigates with buttons, keyboard and pointer swipe", () => {
  const items = [
    { title: "First", details: { brand: "visa", debt: "12", limit: "50", expiry_month: "2030-01" } },
    { title: "Second", details: { brand: "mastercard", debt: "3", limit: "20" } }
  ];
  const changes = [], edits = [], header = new Element("div");
  const root = cards.create({ cards: items, header, onChange: (i) => changes.push(i), onEdit: (item) => edits.push(item), formatMoney: (v) => `€${v}` });
  const viewport = root.query("budget-cards-viewport");
  const status = root.query("budget-cards-status");
  assert.equal(status.textContent, "Card 1 of 2");
  assert.match(root.query("budget-card-sample-number").textContent, /^0000 \d{4} \d{4} \d{4}$/);
  assert.match(root.query("budget-card-sample-label").textContent, /SAMPLE/);
  root.query("budget-cards-controls").children[2].events.click();
  assert.equal(status.textContent, "Card 2 of 2");
  assert.equal(root.query("budget-cards-controls").children.length, 3);
  header.children[0].events.click();
  assert.equal(edits[0], items[1]);
  let prevented = false;
  viewport.events.keydown({ key: "ArrowLeft", preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(status.textContent, "Card 1 of 2");
  viewport.events.pointerdown({ pointerType: "mouse", button: 0, pointerId: 1, clientX: 100, clientY: 0 });
  viewport.events.pointermove({ pointerId: 1, clientX: 40, clientY: 0 });
  viewport.events.pointerup({ pointerId: 1, clientX: 40 });
  assert.equal(status.textContent, "Card 2 of 2");
  viewport.events.pointerdown({ pointerType: "touch", pointerId: 2, clientX: 30, clientY: 0 });
  viewport.events.pointermove({ pointerId: 2, clientX: 90, clientY: 0 });
  viewport.events.pointerup({ pointerId: 2, clientX: 90 });
  assert.equal(status.textContent, "Card 1 of 2");
  assert.deepEqual(changes, [1, 0, 1, 0]);
  assert.match(root.query("budget-cards-summary").children[2].textContent, /€38.00/);
});

test("empty carousel and motion styles remain scoped", () => {
  assert.match(cards.create({ cards: [] }).children[0].textContent, /No cards/);
  const css = fs.readFileSync(require.resolve("../public/budget-cards.css"), "utf8");
  assert.match(css, /\.budget-cards-viewport\.is-transitioning \.budget-cards-slide:not\(\.is-active\)\s*\{\s*filter: blur/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /touch-action:\s*pan-y/);
});
