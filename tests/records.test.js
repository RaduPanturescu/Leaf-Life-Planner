"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("pet records display breed, birthday and both health statuses", () => {
  class Element {
    constructor(tag, className = "", textContent = "") {
      this.tag = tag; this.className = className; this.textContent = textContent;
      this.children = []; this.attributes = {};
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener() {}
    setAttribute(name, value) { this.attributes[name] = value; }
    get childElementCount() { return this.children.length; }
  }
  const container = new Element("div"), count = new Element("span");
  const context = {
    state: { items: [{
      id: "pet-1", kind: "pet", title: "Pip", notes: "",
      details: { entity_type: "record", pet_name: "Pip", species: "Dog", breed: "Collie", color: "Brown and white",
        birthday: "2020-03-01", neutered: true, chipped: false }
    }] },
    document: {
      querySelector: (selector) => selector === "#list-items" ? container : count,
      createElement: (tag) => new Element(tag)
    },
    el: (tag, className, text) => new Element(tag, className, text),
    dateKey: () => "2026-12-21"
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/records.js"), "utf8"), context);
  context.renderRecords("pet");
  const card = container.children[0];
  const facts = card.children[1].children.find((child) => child.className === "records-facts");
  const pairs = facts.children.map((entry) => entry.children.map((child) => child.textContent));
  assert.deepEqual(pairs, [
    ["Pet name", "Pip"], ["Breed", "Collie"], ["Color", "Brown and white"], ["Birthday", "2020-03-01"],
    ["Neutered", "Yes"], ["Chipped", "No"]
  ]);
  context.state.items.push({
    id: "doc-1", kind: "document", title: "Passport", notes: "",
    details: { entity_type: "record", document_type: "Passport", expiry_date: "2027-01-01", reminder_days: "30" }
  });
  context.renderRecords("document");
  const documentFacts = container.children[0].children[1].children.find((child) => child.className === "records-facts");
  assert.deepEqual(documentFacts.children.map((entry) => entry.children[0].textContent), ["Document type", "Expiry date"]);
  context.state.items.push({
    id: "car-1", kind: "vehicle", title: "Car", notes: "",
    details: { entity_type: "record", vehicle: "Car", make: "Peugeot" }
  });
  context.renderRecords("vehicle");
  const carFacts = container.children[0].children[1].children.find((child) => child.className === "records-facts");
  assert.deepEqual(carFacts.children.map((entry) => entry.children.map((child) => child.textContent)),
    [["Vehicle name", "Car"], ["Brand", "Peugeot"]]);
});
