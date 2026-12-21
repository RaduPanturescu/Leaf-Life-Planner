"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const domain = require("../public/domain.js");

class Element {
  constructor(className = "", textContent = "") {
    this.className = className;
    this.textContent = textContent;
    this.children = [];
    this.handlers = {};
    this.attributes = {};
    this.dataset = {};
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.handlers[name] = callback; }
  showModal() { this.open = true; }
  close() { this.open = false; }
}

test("anniversary legend independently filters recurring calendar entries", () => {
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  const html = fs.readFileSync(require.resolve("../public/index.html"), "utf8");
  assert.match(html, /data-calendar-filter="anniversary" aria-pressed="true"/);
  const grid = new Element(), title = new Element(), button = new Element();
  button.dataset.calendarFilter = "anniversary";
  const context = {
    ...domain,
    state: { month: new Date(2026, 11, 1), selected: "2026-12-21", items: [
      { kind: "event", title: "Meeting", date: "2026-12-21" },
      { kind: "anniversary", title: "Birthday", date: "2020-12-21" }
    ] },
    calendarFilters: { event: true, todo: true, admin: true, anniversary: true },
    $: (selector) => selector === "#calendar-grid" ? grid : title,
    el: (_tag, name, text) => new Element(name, text),
    document: {
      createTextNode: (text) => ({ textContent: text }),
      querySelectorAll: () => [button]
    }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf("function renderCalendar()"), source.indexOf("function renderDay()")), context);
  vm.runInContext(source.slice(source.indexOf('document.querySelectorAll("[data-calendar-filter]")'), source.indexOf("function setMenu(")), context);
  const entries = () => grid.children.flatMap((cell) => cell.children.filter((child) => child.className.startsWith("calendar-entry")));
  context.renderCalendar();
  assert.deepEqual(entries().map((entry) => entry.children[1].textContent), ["Meeting", "Birthday"]);
  button.handlers.click();
  assert.equal(button.attributes["aria-pressed"], "false");
  assert.deepEqual(entries().map((entry) => entry.children[1].textContent), ["Meeting"]);
  button.handlers.click();
  assert.equal(button.attributes["aria-pressed"], "true");
  assert.deepEqual(entries().map((entry) => entry.children[1].textContent), ["Meeting", "Birthday"]);
});

test("anniversary colour is loaded, edited and saved with other preferences", async () => {
  const elements = Object.fromEntries(["colors-dialog", "colors-form", "colors-button", "colors-note", "colors-error", "colors-cancel", "colors-save"].map((id) => [`#${id}`, new Element()]));
  elements["#colors-form"].elements = Object.fromEntries(["event", "todo", "admin", "anniversary"].map((key) => [key, { value: "" }]));
  const properties = {}, calls = [];
  const colors = { event: "#123456", todo: "#234567", admin: "#345678", anniversary: "#456789" };
  const context = {
    state: { preview: false },
    $: (selector) => elements[selector],
    showAppDialog: (dialog) => dialog.showModal(),
    document: { documentElement: { style: { setProperty: (name, value) => { properties[name] = value; } } } },
    api: async (url, options) => { calls.push({ url, options }); return { colors }; },
    showNotice: () => {}
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/colors.js"), "utf8"), context);
  await context.loadColors();
  assert.equal(properties["--calendar-anniversary"], "#456789");
  context.setupColors();
  elements["#colors-button"].handlers.click();
  assert.equal(elements["#colors-form"].elements.anniversary.value, "#456789");
  elements["#colors-form"].elements.anniversary.value = "#abcdef";
  await elements["#colors-form"].handlers.submit({ preventDefault() {} });
  assert.equal(JSON.parse(calls[1].options.body).colors.anniversary, "#abcdef");
  assert.equal(properties["--calendar-anniversary"], "#abcdef");
  assert.equal(elements["#colors-dialog"].open, false);
});
