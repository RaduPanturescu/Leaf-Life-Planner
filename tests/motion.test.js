"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function harness({ reduced = false } = {}) {
  let nextTimer = 0;
  const timers = new Map();
  const durations = new Map();
  class Element {
    constructor() {
      this.handlers = {};
      this.children = [];
      this.attributes = {};
      this.style = { setProperty: (name, value) => { this.style[name] = value; } };
      this.isConnected = true;
      this.classes = new Set();
      this.classList = {
        add: (name) => this.classes.add(name),
        remove: (name) => this.classes.delete(name)
      };
    }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    setAttribute(name, value) { this.attributes[name] = value; }
    setPointerCapture() {}
    closest() { return null; }
    append(...children) { this.children.push(...children); }
    emit(name, event = {}) { this.handlers[name]?.({ preventDefault() {}, ...event }); }
  }
  const media = { matches: reduced, addEventListener(_name, listener) { this.change = listener; } };
  const context = {
    window: { matchMedia: () => media, innerWidth: 1000, innerHeight: 800, confirm: () => true },
    document: { createElement: () => new Element(), addEventListener() {} },
    setTimeout: (callback, duration) => { const id = ++nextTimer; timers.set(id, callback); durations.set(id, duration); return id; },
    clearTimeout: (id) => { timers.delete(id); durations.delete(id); }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/motion.js"), "utf8"), context);
  return { context, timers, durations, media };
}

function feedRow(top = 10) {
  const handlers = {};
  const row = {
    animations: [],
    getBoundingClientRect: () => ({ left: 10, right: 110, top, bottom: top + 20, width: 100, height: 20 }),
    contains: (element) => !!element && element === row.focused,
    addEventListener: (name, callback) => { handlers[name] = callback; },
    removeEventListener: (name) => { delete handlers[name]; },
    emit: (name) => handlers[name]?.(),
    animate(keyframes, options) {
      const animation = { keyframes, options, cancel() { this.cancelled = true; this.oncancel?.(); } };
      this.animations.push(animation);
      return animation;
    }
  };
  return row;
}

test("feed rows stagger by 50ms, cap the cascade, and ignore offscreen rows", () => {
  const { context } = harness();
  const rows = Array.from({ length: 12 }, () => feedRow());
  const offscreen = feedRow(900);
  context.animateFeedRows("feed", [[offscreen, "off"], ...rows.map((row, i) => [row, i])]);
  assert.equal(offscreen.animations.length, 0);
  assert.deepEqual(rows.slice(0, 8).map((row) => row.animations[0].options.delay), [0, 50, 100, 150, 200, 250, 300, 350]);
  assert.equal(rows[8].animations.length, 0);
  assert.equal(rows[0].animations[0].keyframes[0].transform, "translateY(10px)");
});

test("stationary feed rows retain the cascade without vertical movement", () => {
  const { context } = harness();
  const rows = [feedRow(), feedRow()];
  context.animateFeedRows("day:1", rows.map((row, i) => [row, i]), { translate: false });
  assert.deepEqual(rows.map((row) => row.animations[0].options.delay), [0, 50]);
  for (const row of rows) {
    assert.equal(row.animations[0].keyframes[0].transform, undefined);
    assert.equal(row.animations[0].keyframes[1].transform, undefined);
  }
});

test("feed identities survive DOM replacement and newly added rows animate without replay", () => {
  const { context } = harness();
  context.animateFeedRows("feed", [[feedRow(), "one"], [feedRow(), "two"]]);
  const one = feedRow(), two = feedRow(), three = feedRow();
  context.animateFeedRows("feed", [[one, "one"], [two, "two"], [three, "three"]]);
  assert.equal(one.animations.length, 0);
  assert.equal(two.animations.length, 0);
  assert.equal(three.animations[0].options.delay, 0);
  const hidden = feedRow(900);
  context.animateFeedRows("hidden", [[hidden, "item"]]);
  const shown = feedRow();
  context.animateFeedRows("hidden", [[shown, "item"]]);
  assert.equal(shown.animations.length, 1);
});

test("resetting one feed scope replays its rows without affecting other scopes", () => {
  const { context } = harness();
  context.animateFeedRows("budget:recent", [[feedRow(), "one"]]);
  context.animateFeedRows("budget:categories", [[feedRow(), "food"]]);
  context.resetFeedMotion("budget:recent");
  const recent = feedRow(), category = feedRow();
  context.animateFeedRows("budget:recent", [[recent, "one"]]);
  context.animateFeedRows("budget:categories", [[category, "food"]]);
  assert.equal(recent.animations.length, 1);
  assert.equal(category.animations.length, 0);
});

test("view re-entry and day selection restart cascades but same-view renders do not", () => {
  const { context } = harness();
  function render(view, scope, day) {
    context.activateFeedView(view, day);
    const first = feedRow(), second = feedRow();
    context.animateFeedRows(scope, [[first, 1], [second, 2]]);
    return [first, second];
  }
  assert.equal(render("todo", "list:todo")[1].animations[0].options.delay, 50);
  assert.equal(render("todo", "list:todo")[0].animations.length, 0);
  render("shopping", "empty");
  assert.equal(render("todo", "list:todo")[0].animations.length, 1);
  assert.equal(render("admin", "admin:users")[0].animations.length, 1);
  assert.equal(render("admin", "admin:users")[0].animations.length, 0);
  render("calendar", "day:1", "1");
  assert.equal(render("calendar", "day:1", "1")[0].animations.length, 0);
  assert.equal(render("calendar", "day:2", "2")[0].animations.length, 1);
  assert.equal(render("calendar", "day:1", "1")[0].animations.length, 1);
  assert.equal(render("admin", "admin:users")[0].animations.length, 1);
});

test("the app activates feed views on navigation and keeps same-view rerenders stable", () => {
  const { context } = harness();
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  const elements = new Map();
  context.$ = (selector) => {
    if (!elements.has(selector)) elements.set(selector, { classList: { toggle() {} } });
    return elements.get(selector);
  };
  context.document.querySelectorAll = () => [];
  context.state = { view: "todo", selected: "2026-12-21", items: [] };
  context.names = {};
  context.renderTicker = () => {};
  let latest;
  const renderFeed = (scope) => {
    latest = feedRow();
    context.animateFeedRows(scope, [[latest, "one"]]);
  };
  context.renderList = () => { if (context.state.view !== "shopping") renderFeed(`list:${context.state.view}`); };
  context.renderAdmin = () => renderFeed("admin:users");
  vm.runInContext(source.slice(source.indexOf("function render()"), source.indexOf("function field(")), context);
  context.render();
  assert.equal(latest.animations.length, 1);
  context.render();
  assert.equal(latest.animations.length, 0);
  context.state.view = "shopping"; context.render();
  context.state.view = "todo"; context.render();
  assert.equal(latest.animations.length, 1);
  context.state.view = "admin"; context.render();
  assert.equal(latest.animations.length, 1);
  context.render();
  assert.equal(latest.animations.length, 0);
  context.state.view = "todo"; context.render();
  context.state.view = "admin"; context.render();
  assert.equal(latest.animations.length, 1);
});

test("returning from profile restarts the previous feed cascade", () => {
  const { context } = harness();
  const source = fs.readFileSync(require.resolve("../public/profile.js"), "utf8");
  context.state = { view: "todo", selected: "2026-12-21" };
  context.page = { classList: { add() {}, remove() {} } };
  context.passwordForm = { reset() {} };
  context.renderTicker = () => {};
  context.document.querySelector = () => ({ classList: { add() {} } });
  context.document.querySelectorAll = () => [];
  let latest;
  context.render = () => {
    context.activateFeedView(context.state.view, context.state.selected);
    latest = feedRow();
    context.animateFeedRows("list:todo", [[latest, "one"]]);
  };
  vm.runInContext(source.slice(source.indexOf("  const originalRender = render;"), source.indexOf("  const originalEnter = enter;")), context);
  context.render();
  assert.equal(latest.animations.length, 1);
  context.render();
  assert.equal(latest.animations.length, 0);
  context.state.view = "profile";
  context.render();
  context.render();
  context.state.view = "todo";
  context.render();
  assert.equal(latest.animations.length, 1);
});

test("record activities replay on re-entry and reopening, not on unrelated renders", () => {
  const { context } = harness();
  class Node {
    constructor(tag, name = "", text = "") {
      this.tag = tag; this.className = name; this.textContent = text;
      this.children = []; this.handlers = {}; this.animations = [];
    }
    append(...children) { children.forEach((child) => { child.parent = this; this.children.push(child); }); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    get childElementCount() { return this.children.length; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    removeEventListener(name) { delete this.handlers[name]; }
    setAttribute() {}
    contains() { return false; }
    getBoundingClientRect() {
      for (let parent = this.parent; parent; parent = parent.parent) {
        if (parent.tag === "details" && !parent.open) return { width: 0, height: 0 };
      }
      return { left: 10, right: 110, top: 10, bottom: 30, width: 100, height: 20 };
    }
    animate(keyframes, options) {
      const animation = { keyframes, options, cancel() { this.oncancel?.(); } };
      this.animations.push(animation);
      return animation;
    }
    toggle() { this.open = !this.open; this.handlers.toggle(); }
  }
  const container = new Node("div"), count = new Node("span");
  context.document.querySelector = (selector) => selector === "#list-items" ? container : count;
  context.el = (tag, name, text) => new Node(tag, name, text);
  context.dateKey = () => "2026-12-21";
  context.state = { items: [
    { id: "p", kind: "pet", title: "Pet", details: { entity_type: "record" } },
    { id: "up", kind: "pet", title: "Upcoming", details: { entity_type: "activity", parent_id: "p" } },
    { id: "past", kind: "pet", title: "Past", completed: true, details: { entity_type: "activity", parent_id: "p" } }
  ] };
  vm.runInContext(fs.readFileSync(require.resolve("../public/records.js"), "utf8"), context);
  function rows() {
    const card = container.children[0], body = card.children[1];
    const upcoming = body.children.find((child) => child.className === "records-activity");
    const pastBox = body.children.find((child) => child.className === "records-past");
    return { card, upcoming, pastBox, past: pastBox.children[1] };
  }
  context.activateFeedView("pet");
  context.renderRecords("pet");
  let { card, upcoming, pastBox, past } = rows();
  card.toggle();
  assert.equal(upcoming.animations.length, 1);
  pastBox.toggle();
  assert.equal(past.animations.length, 1);
  pastBox.toggle(); pastBox.toggle();
  assert.equal(past.animations.length, 2);
  assert.equal(upcoming.animations.length, 1);
  card.toggle(); card.toggle();
  assert.equal(upcoming.animations.length, 2);
  assert.equal(past.animations.length, 3);
  context.renderRecords("pet");
  ({ card, upcoming, pastBox, past } = rows());
  assert.equal(card.animations.length, 0);
  assert.equal(upcoming.animations.length, 0);
  assert.equal(past.animations.length, 0);
  context.activateFeedView("shopping");
  context.activateFeedView("pet");
  context.renderRecords("pet");
  ({ card, upcoming, past } = rows());
  assert.equal(card.animations.length, 1);
  assert.equal(upcoming.animations.length, 1);
  assert.equal(past.animations.length, 1);
});

test("feed motion respects reduced motion and immediately stops for focus, pointer, or preference changes", () => {
  const { context, media } = harness();
  const focused = feedRow(), pointer = feedRow(), preference = feedRow();
  context.animateFeedRows("feed", [[focused, 1], [pointer, 2], [preference, 3]]);
  focused.emit("focusin");
  pointer.emit("pointerdown");
  media.matches = true;
  media.change();
  assert.equal(focused.animations[0].cancelled, true);
  assert.equal(pointer.animations[0].cancelled, true);
  assert.equal(preference.animations[0].cancelled, true);
  const next = feedRow();
  context.animateFeedRows("feed", [[next, 4]]);
  assert.equal(next.animations.length, 0);
  media.matches = false;
  context.animateFeedRows("feed", [[next, 4]]);
  assert.equal(next.animations.length, 0);
});

test("day feed registers non-shopping entries only", () => {
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  const elements = new Map();
  const entries = [
    { item: { id: "task", kind: "todo" }, title: "Task" },
    { item: { id: "event", kind: "event" }, title: "Event" },
    { item: { id: "shopping", kind: "shopping" }, title: "Shopping" }
  ];
  let registered;
  const context = {
    state: { selected: "2026-12-21", items: [] },
    parseDate: () => new Date(2026, 11, 21), dateKey: () => "2026-12-21",
    calendarEntries: () => entries,
    calendarRow: (entry) => ({ entry }),
    el: () => ({ append() {} }),
    $: (selector) => {
      if (!elements.has(selector)) elements.set(selector, { replaceChildren() {} });
      return elements.get(selector);
    },
    animateFeedRows: (scope, rows, options) => { registered = { scope, rows, options }; }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf("function renderDay()"), source.indexOf("function renderList()")), context);
  context.renderDay();
  assert.equal(registered.scope, "day:2026-12-21");
  assert.deepEqual(Array.from(registered.rows, ([row]) => row.entry.item.id), ["task", "event"]);
  assert.equal(registered.options.translate, false);
});

test("hold controls execute only after a complete hold and cancel on release", () => {
  const { context, timers } = harness();
  let actions = 0;
  const button = context.holdButton("delete", () => actions++, "Delete?");
  assert.equal(button.children[1].textContent, "Hold to delete");
  button.emit("pointerdown", { button: 0, isPrimary: true, pointerId: 1 });
  assert.equal(button.classes.has("holding"), true);
  button.emit("pointerup", { pointerId: 1 });
  assert.equal(timers.size, 0);
  assert.equal(actions, 0);
  button.emit("pointerdown", { button: 0, isPrimary: true, pointerId: 1 });
  [...timers.values()][0]();
  assert.equal(actions, 1);
  button.emit("click", { detail: 1 });
  assert.equal(actions, 1);
  button.emit("click", { detail: 0 });
  assert.equal(actions, 2);
});

test("removed buttons cannot execute a pending hold", () => {
  const { context, timers } = harness();
  let actions = 0;
  const button = context.holdButton("delete", () => actions++, "Delete?");
  button.emit("pointerdown", { button: 0, isPrimary: true, pointerId: 1 });
  button.isConnected = false;
  [...timers.values()][0]();
  assert.equal(actions, 0);
});

test("hold controls use their configured duration for both timer and progress", () => {
  const { context, durations } = harness();
  const button = context.holdButton("delete", () => {}, "Delete?");
  context.setupHoldToConfirm(button, () => {}, "Clear month?", 2700);
  button.emit("pointerdown", { button: 0, isPrimary: true, pointerId: 1 });
  assert.equal(button.style["--hold-duration"], "2700ms");
  assert.equal([...durations.values()][0], 2700);
});

test("modal scroll lock survives switching dialogs and restores the original position", () => {
  const { context } = harness();
  const dialogs = [];
  context.document.body = { style: { position: "", top: "", left: "", width: "" } };
  context.document.querySelector = () => dialogs.find((dialog) => dialog.open) || null;
  context.window.scrollX = 0;
  context.window.scrollY = 250;
  context.window.scrollTo = (x, y) => { context.window.scrollX = x; context.window.scrollY = y; };
  function dialog() {
    const handlers = {};
    const element = {
      showModal() { this.open = true; },
      addEventListener(name, callback) { handlers[name] = callback; },
      removeEventListener(name) { delete handlers[name]; },
      close() { this.open = false; handlers.close(); }
    };
    dialogs.push(element);
    return element;
  }
  const first = dialog(), second = dialog();
  context.showAppDialog(first);
  assert.equal(context.document.body.style.top, "-250px");
  context.showAppDialog(second);
  first.close();
  assert.equal(context.document.body.style.position, "fixed");
  second.close();
  assert.equal(context.document.body.style.position, "");
  assert.equal(context.window.scrollY, 250);
});

test("backdrop dismisses only a complete outside click and respects cancel safeguards", () => {
  const { context } = harness();
  context.document.body = { style: {} };
  context.document.querySelector = () => null;
  context.window.scrollTo = () => {};
  const handlers = {};
  let requests = 0;
  const dialog = {
    showModal() {},
    addEventListener(name, callback) { handlers[name] = callback; },
    removeEventListener(name) { delete handlers[name]; },
    getBoundingClientRect() { return { left: 100, right: 300, top: 100, bottom: 300 }; },
    requestClose() { requests++; }
  };
  context.showAppDialog(dialog);
  const event = (x, y, extra = {}) => ({ target: dialog, clientX: x, clientY: y, isPrimary: true, button: 0, pointerId: 1, ...extra });
  handlers.pointerdown(event(150, 150));
  handlers.pointerup(event(50, 50));
  assert.equal(requests, 0);
  handlers.pointerdown(event(50, 50));
  handlers.pointerup(event(150, 150));
  assert.equal(requests, 0);
  handlers.pointerdown(event(50, 50, { button: 2 }));
  handlers.pointerup(event(50, 50));
  assert.equal(requests, 0);
  handlers.pointerdown(event(50, 50));
  handlers.pointercancel();
  handlers.pointerup(event(50, 50));
  assert.equal(requests, 0);
  handlers.pointerdown(event(50, 50));
  handlers.pointerup(event(50, 50));
  assert.equal(requests, 1);
});
