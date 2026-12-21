"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("section add buttons describe what they create", () => {
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  const elements = new Map();
  const context = {
    state: { view: "", items: [] },
    names: {},
    recordKinds: ["document", "vehicle", "pet"],
    $: (selector) => {
      if (!elements.has(selector)) elements.set(selector, {
        textContent: "", classList: { toggle() {}, add() {} }, replaceChildren() {}
      });
      return elements.get(selector);
    },
    el: () => ({}),
    renderRecords() {}, renderShopping() {}, renderAnniversaries() {},
    renderTodos() {}, renderBudget() {}, renderLoans() {}
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf("function renderList()"), source.indexOf("function renderAdmin()")), context);
  for (const [view, label] of Object.entries({
    todo: "+ Add to-do", shopping: "+ Add shopping list", anniversary: "+ Add birthday",
    document: "+ Add document", vehicle: "+ Add vehicle", pet: "+ Add pet",
    medication: "+ Add new", budget: "+ Add new", loan: "+ Add property or loan"
  })) {
    context.state.view = view;
    context.renderList();
    assert.equal(elements.get("#add-button .magnetic-label").textContent, label);
  }
});
