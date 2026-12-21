"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { calendarEntries, completableCalendarItems } = require("../public/domain.js");
const { loanCalculate, loanBaseline, loanInstallmentUpdate, loanPrepareUpdate } = require("../public/loans.js");
const { randomUUID } = require("node:crypto");

function loan(overrides = {}) {
  return {
    id: "loan", kind: "loan", title: "Mortgage", date: null, priority: "medium", notes: "",
    completed: false, updated_at: "v1",
    details: { principal: "120000", interest: "5", years: "10", first_payment_date: "2026-01-31", payment_day: "31", ...overrides }
  };
}

test("legacy progress is frozen at migration, including an explicit count", () => {
  const legacy = loan();
  const baseline = loanBaseline(legacy, new Date(2026, 1, 28));
  assert.equal(baseline.details.payments_made, "2");
  assert.equal(loanCalculate(baseline.details, new Date(2030, 0, 1)).paymentsMade, 2);
  assert.equal(loanBaseline(loan({ payments_made: "4" }), new Date(2026, 1, 28)).details.payments_made, "4");
  const withoutDate = loan({ first_payment_date: "", payment_day: "" });
  const fixed = loanBaseline(withoutDate, new Date(2026, 1, 28));
  assert.equal(fixed.details.first_payment_date, "2026-03-01");
  assert.equal(fixed.details.payments_made, "0");
});

test("calendar derives month-end installments, paid status and ordered updates", () => {
  let item = loan({ payments_made: "0" });
  assert.equal(calendarEntries([item], "2026-02-27").length, 0);
  assert.equal(calendarEntries([item], "2026-02-28")[0].next, false);
  assert.throws(() => loanInstallmentUpdate(item, 2), /earliest unpaid/);
  const before = loanCalculate(item.details);
  item = loanInstallmentUpdate(item, 1);
  const after = loanCalculate(item.details);
  assert.equal(after.paymentsMade, 1);
  assert.equal(after.currentBalance, before.schedule[0].balance);
  assert.equal(after.interestPaid, before.schedule[0].interest);
  assert.ok(after.totalInterest - after.interestPaid < before.totalInterest);
  assert.equal(calendarEntries([item], "2026-01-31")[0].completed, true);
  assert.equal(calendarEntries([item], "2026-02-28")[0].next, true);
  assert.equal(calendarEntries([item], "2026-03-31")[0].completed, false);
  assert.throws(() => loanInstallmentUpdate(item, 1), /earliest unpaid/);
  assert.deepEqual(completableCalendarItems([item], "2026-01-01", "2026-12-31"), []);
  assert.equal(calendarEntries([], "2026-01-31").length, 0);
});

test("calendar uses the actual first date even when the regular payment day differs", () => {
  const item = loan({ first_payment_date: "2028-01-15", payment_day: "31", payments_made: "0" });
  assert.equal(calendarEntries([item], "2028-01-31").length, 0);
  assert.equal(calendarEntries([item], "2028-01-15")[0].next, true);
  assert.equal(calendarEntries([item], "2028-02-29")[0].next, false);
  assert.throws(() => loanInstallmentUpdate(item, 2), /earliest unpaid/);
});

test("paid history locks schedule terms even after correcting the paid count", async () => {
  const h = harness(loan({ payments_made: "1" }), true);
  const original = h.state.items[0];
  for (const [field, value] of [["interest", "9"], ["payment_day", "15"], ["first_payment_date", "2026-02-28"], ["property_tax_annual", "120"]]) {
    await assert.rejects(h.context.save({ ...original, details: { ...original.details, [field]: value } }), /terms cannot be changed/);
  }
  await assert.rejects(h.context.save({ ...original, details: { ...original.details, payments_made: "" } }), /cannot be removed/);
  await h.context.save({ ...original, title: "Renamed", details: { ...original.details, payments_made: "0" } });
  assert.equal(h.state.items[0].details.history_locked, "1");
  const reset = h.state.items[0];
  await assert.rejects(h.context.save({ ...reset, details: { ...reset.details, history_locked: "", interest: "2" } }), /terms cannot be changed/);
  assert.equal(h.previewStore.get("loan").details.interest, "5");
});

function harness(initial, preview = false) {
  let database = structuredClone(initial);
  const previewStore = new Map([[initial.id, structuredClone(initial)]]);
  let fail = false, calls = 0, release;
  const state = { items: [structuredClone(initial)], preview };
  const context = {
    state, busyLoans: new Set(), crypto: { randomUUID },
    loanBaseline, loanInstallmentUpdate, loanPrepareUpdate,
    render() {}, ensureShoppingListBeforeItemRemoval: async () => {},
    writePreviewLoan: async (item, expected, operation) => {
      if (fail) throw new Error("Save failed");
      const current = previewStore.get(item.id);
      if (expected === null ? !!current : !current || current.updated_at !== expected) throw new Error("Conflict");
      if (operation === "delete") previewStore.delete(item.id);
      else { item = loanPrepareUpdate(current || null, item); previewStore.set(item.id, structuredClone(item)); }
      return item;
    },
    api: async (_url, options) => {
      calls++;
      if (release) await new Promise((resolve) => { release.resolve = resolve; });
      if (fail) throw new Error("Save failed");
      if (options.headers["X-Item-Version"] !== database.updated_at) throw new Error("Conflict");
      database = { ...JSON.parse(options.body), id: database.id, updated_at: `v${calls + 1}` };
      return structuredClone(database);
    }
  };
  vm.createContext(context);
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  vm.runInContext(source.slice(source.indexOf("function payload("), source.indexOf("function itemDescription(")), context);
  vm.runInContext(source.slice(source.indexOf("async function completeLoanInstallment("), source.indexOf("function loanCalendarRow(")), context);
  vm.runInContext(source.slice(source.indexOf("async function freezeLoanBaselines("), source.indexOf("async function enter(")), context);
  return { context, state, previewStore, get database() { return database; }, get calls() { return calls; },
    fail(value) { fail = value; }, block() { release = {}; }, unblock() { release.resolve(); release = null; } };
}

test("migration and payment survive reload; failures and stale or duplicate saves do not advance progress", async () => {
  const h = harness(loan());
  assert.equal(await h.context.freezeLoanBaselines(new Date(2026, 1, 28)), 0);
  assert.equal(h.database.details.payments_made, "2");
  h.state.items = [structuredClone(h.database)];
  await h.context.completeLoanInstallment("loan", 3);
  assert.equal(h.database.details.payments_made, "3");
  h.state.items = [structuredClone(h.database)];
  await assert.rejects(h.context.completeLoanInstallment("loan", 3), /earliest unpaid/);
  h.fail(true);
  await assert.rejects(h.context.completeLoanInstallment("loan", 4), /Save failed/);
  assert.equal(h.state.items[0].details.payments_made, "3");
  h.fail(false);
  h.block();
  const saving = h.context.completeLoanInstallment("loan", 4);
  await assert.rejects(h.context.completeLoanInstallment("loan", 4), /being updated/);
  h.unblock();
  await saving;
  assert.equal(h.database.details.payments_made, "4");
  assert.equal(loanCalculate(h.database.details, new Date(2035, 0, 1)).paymentsMade, 4);
});

test("preview progress survives reload and failed baseline migration hides unpersisted status", async () => {
  const preview = harness(loan(), true);
  assert.equal(await preview.context.freezeLoanBaselines(new Date(2026, 1, 28)), 0);
  await preview.context.completeLoanInstallment("loan", 3);
  assert.equal(preview.state.items[0].details.payments_made, "3");
  preview.state.items = [structuredClone(preview.previewStore.get("loan"))];
  assert.equal(await preview.context.freezeLoanBaselines(new Date(2030, 0, 1)), 0);
  assert.equal(preview.state.items[0].details.payments_made, "3");
  const failed = harness(loan());
  failed.fail(true);
  assert.equal(await failed.context.freezeLoanBaselines(new Date(2026, 1, 28)), 1);
  assert.equal(failed.state.items[0].details.payments_made, undefined);
  assert.equal(failed.state.items[0].loanBaselinePending.details.payments_made, "2");
  assert.deepEqual(calendarEntries(failed.state.items, "2026-01-31"), []);
  await assert.rejects(failed.context.completeLoanInstallment("loan", 3), /could not be calculated/);
  failed.fail(false);
  await failed.context.retryLoanBaseline("loan");
  assert.equal(failed.database.details.payments_made, "2");
  assert.equal(failed.state.items[0].loanBaselinePending, undefined);
});

test("calendar row marks only the next installment and opens its details", async () => {
  class Element {
    constructor(name, text) { this.className = name; this.textContent = text; this.children = []; this.handlers = {}; }
    append(...children) { this.children.push(...children); }
    setAttribute(name, value) { this[name] = value; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
  }
  const h = harness(loan({ payments_made: "0" }), true);
  let opened;
  Object.assign(h.context, {
    el: (_tag, name, text) => new Element(name, text),
    loanMoney: (amount) => `€${amount}`,
    openLoanInstallment: (id, number) => { opened = [id, number]; },
    showNotice: (message) => { throw new Error(message); }
  });
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  vm.runInContext(source.slice(source.indexOf("function loanCalendarRow("), source.indexOf("function openLoanInstallment(")), h.context);
  const february = calendarEntries(h.state.items, "2026-02-28")[0];
  assert.equal(h.context.loanCalendarRow(february).children[0].disabled, true);
  const january = calendarEntries(h.state.items, "2026-01-31")[0];
  const row = h.context.loanCalendarRow(january);
  row.children[1].handlers.click();
  assert.deepEqual(opened, ["loan", 1]);
  await row.children[0].handlers.click();
  assert.equal(h.state.items[0].details.payments_made, "1");
  assert.equal(h.context.loanCalendarRow(calendarEntries(h.state.items, "2026-01-31")[0]).children[0].disabled, true);
  assert.equal(h.context.loanCalendarRow(calendarEntries(h.state.items, "2026-02-28")[0]).children[0].disabled, false);
});

test("preview rejects stale writes and persists deletion", async () => {
  const h = harness(loan({ payments_made: "0" }), true);
  const stale = structuredClone(h.state.items[0]);
  await h.context.completeLoanInstallment("loan", 1);
  await assert.rejects(h.context.save(stale), /changed/);
  h.previewStore.set("loan", { ...h.previewStore.get("loan"), updated_at: "another-tab" });
  await assert.rejects(h.context.completeLoanInstallment("loan", 2), /Conflict/);
  assert.equal(h.state.items[0].details.payments_made, "1");
  h.state.items = [structuredClone(h.previewStore.get("loan"))];
  await h.context.remove(h.state.items[0]);
  assert.equal(h.previewStore.has("loan"), false);
  assert.equal(h.state.items.length, 0);
});

test("preview transaction rejects paid-history edits against the stored loan", async () => {
  let stored = loan({ payments_made: "1" });
  const db = {
    close() {},
    transaction() {
      let aborted = false;
      const tx = {
        abort() { aborted = true; queueMicrotask(() => tx.onabort()); },
        objectStore() {
          return {
            get() {
              const request = {};
              queueMicrotask(() => {
                request.result = stored;
                request.onsuccess();
                if (!aborted) tx.oncomplete();
              });
              return request;
            },
            put(item) { stored = structuredClone(item); },
            delete() { stored = undefined; }
          };
        }
      };
      return tx;
    }
  };
  const context = { openPreviewLoanDatabase: async () => db, loanPrepareUpdate };
  vm.createContext(context);
  const source = fs.readFileSync(require.resolve("../public/app.js"), "utf8");
  vm.runInContext(source.slice(source.indexOf("async function writePreviewLoan("), source.indexOf("function payload(")), context);
  const changed = { ...stored, details: { ...stored.details, interest: "10" } };
  await assert.rejects(context.writePreviewLoan(changed, stored.updated_at), /terms cannot be changed/);
  assert.equal(stored.details.interest, "5");
  const corrected = { ...stored, updated_at: "v2", details: { ...stored.details, payments_made: "0" } };
  await context.writePreviewLoan(corrected, "v1");
  assert.equal(stored.details.history_locked, "1");
  await assert.rejects(context.writePreviewLoan({ ...stored, details: { ...stored.details, interest: "10" } }, "v2"), /terms cannot be changed/);
});
