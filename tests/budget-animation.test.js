"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function harness(reduced = false) {
  class Element {
    constructor(tag, className = "", textContent = "") {
      this.tag = tag; this.className = className; this.textContent = textContent;
      this.children = []; this.attributes = {};
      this.classList = { add: (value) => { this.className += ` ${value}`; } };
    }
    append(...children) { this.children.push(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
  }
  const context = {
    Intl, reducedMotion: { matches: reduced },
    document: { createTextNode: (text) => ({ textContent: text }) },
    el: (tag, className, text) => new Element(tag, className, text)
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/budget.js"), "utf8"), context);
  return context;
}

test("changed amounts roll and flash in the requested direction", () => {
  const context = harness();
  const up = context.budgetAmount(11000, 10000, 1);
  const down = context.budgetAmount(9000, 10000, -1);
  for (const [amount, direction] of [[up, "up"], [down, "down"]]) {
    assert.match(amount.className, new RegExp(`budget-flash-${direction}`));
    assert.equal(amount.children[0].className, "sr-only");
    assert.equal(amount.children[1].attributes["aria-hidden"], "true");
    const digits = amount.children[1].children.filter((child) => child.className === "budget-odometer-digit");
    assert.ok(digits.length > 0);
    assert.ok(digits.every((digit) => digit.children[0].className.includes(`roll-${direction}`)));
  }
  assert.equal(up.children[0].textContent, "€110.00");
  assert.equal(down.children[0].textContent, "€90.00");
});

test("unchanged, initial and reduced-motion amounts remain static", () => {
  for (const amount of [
    harness().budgetAmount(100, null, 0),
    harness().budgetAmount(100, 100, 0),
    harness(true).budgetAmount(100, 0, 1)
  ]) {
    assert.equal(amount.textContent, "€1.00");
    assert.equal(amount.children.length, 0);
  }
});
