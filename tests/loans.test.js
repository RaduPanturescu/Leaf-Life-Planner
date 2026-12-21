"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loanCalculate, loanChartBreakdown, loanWizardStepsFor, loanWizardValidate, loanWizardPayload } = require("../public/loans.js");
const fs = require("node:fs");
const vm = require("node:vm");

function details(overrides = {}) {
  return {
    loan_type: "mortgage",
    property_price: "250000",
    down_payment: "50000",
    interest: "0",
    years: "10",
    term_months: "0",
    first_payment_date: "2026-01-31",
    payment_day: "31",
    property_tax_annual: "2400",
    home_insurance_annual: "1200",
    pmi_monthly: "0",
    hoa_monthly: "100",
    maintenance_monthly: "50",
    closing_costs: "8000",
    extra_payment: "0",
    monthly_rent: "0",
    ...overrides
  };
}

test("mortgage schedule splits principal, interest, costs, and payment dates", () => {
  const result = loanCalculate(details(), new Date(2026, 1, 28));
  assert.ok(result);
  assert.equal(result.principal, 200000);
  assert.equal(result.basePayment, 1666.67);
  assert.equal(result.schedule.length, 120);
  assert.equal(result.schedule[0].dateKey, "2026-01-31");
  assert.equal(result.schedule[1].dateKey, "2026-02-28");
  assert.equal(result.schedule[2].dateKey, "2026-03-31");
  assert.equal(result.paymentsMade, 2);
  assert.equal(result.principalPaid, 3333.34);
  assert.equal(result.totalInterest, 0);
  assert.equal(result.monthlyAllIn, 2116.67);
  assert.equal(result.cashToClose, 58000);
});

test("positive rates amortize the loan and extra principal shortens repayment", () => {
  const regular = loanCalculate(details({ interest: "4.5", years: "30" }));
  const extra = loanCalculate(details({ interest: "4.5", years: "30", extra_payment: "200" }));
  assert.ok(regular && extra);
  assert.ok(regular.totalInterest > 0);
  assert.ok(extra.totalInterest < regular.totalInterest);
  assert.ok(extra.schedule.length < regular.schedule.length);
  assert.equal(extra.schedule.at(-1).balance, 0);
});

test("manual paid-payment count overrides date-based progress", () => {
  const result = loanCalculate(details({ payments_made: "4" }), new Date(2026, 1, 1));
  assert.ok(result);
  assert.equal(result.paymentsMade, 4);
  assert.equal(result.explicitPayments, true);
});

test("first installment uses its actual date and later dates use the payment day", () => {
  const result = loanCalculate(details({ first_payment_date: "2028-01-15", payment_day: "31", payments_made: "0" }));
  assert.deepEqual(result.schedule.slice(0, 3).map((payment) => payment.dateKey),
    ["2028-01-15", "2028-02-29", "2028-03-31"]);
});

test("final installment clears cent rounding residual and fully paid chart has no next payment", () => {
  const result = loanCalculate(details({ property_price: "1000", down_payment: "0", years: "1", interest: "0", payments_made: "12" }));
  assert.equal(result.schedule.at(-1).payment, 83.37);
  assert.equal(result.schedule.at(-1).balance, 0);
  assert.equal(result.currentBalance, 0);
  assert.equal(result.principalPaid, 1000);
  assert.equal(loanChartBreakdown(result, "next"), null);
  assert.equal(loanChartBreakdown(result, "full").principal, 1000);
});

test("rental yield is calculated from annual rent", () => {
  const result = loanCalculate(details({ monthly_rent: "2200" }));
  assert.ok(result);
  assert.equal(result.grossYield, 10.56);
});

test("invalid terms, dates, and down payments are rejected", () => {
  assert.equal(loanCalculate(details({ down_payment: "250001" })), null);
  assert.equal(loanCalculate(details({ first_payment_date: "2026-02-31" })), null);
  assert.equal(loanCalculate(details({ interest: "101" })), null);
});

test("wizard filters conditional steps and validates each field", () => {
  const personal = loanWizardStepsFor("personal");
  const mortgage = loanWizardStepsFor("mortgage");
  assert.ok(personal.some((step) => step.id === "amount"));
  assert.ok(!personal.some((step) => step.id === "property-costs"));
  assert.ok(mortgage.some((step) => step.id === "purchase"));
  assert.ok(mortgage.some((step) => step.id === "property-costs"));
  for (const step of mortgage) {
    if (step.id !== "property-costs") assert.equal(step.fields.length, 1, step.id);
  }
  const step = (id) => mortgage.find((entry) => entry.id === id);
  assert.match(loanWizardValidate(step("type"), {}), /loan type/);
  assert.match(loanWizardValidate(step("name"), { title: "  " }), /Loan name/);
  assert.equal(loanWizardValidate(step("name"), { title: "é".repeat(100) }), "");
  assert.match(loanWizardValidate(step("name"), { title: "é".repeat(101) }), /200 UTF-8 bytes/);
  assert.match(loanWizardValidate(step("name"), { title: "home\0" }), /null/);
  assert.match(loanWizardValidate(step("down-payment"), { property_price: "100", down_payment: "100" }), /less than/);
  assert.match(loanWizardValidate(step("interest"), { interest: "101" }), /valid/);
  assert.match(loanWizardValidate(step("interest"), { interest: "3.1234" }), /valid/);
  assert.equal(loanWizardValidate(step("interest"), { interest: "1.25e-1" }), "");
  assert.match(loanWizardValidate(step("purchase"), { property_price: "0.001" }), /valid/);
  assert.match(loanWizardValidate(step("purchase"), { property_price: "1000000000000.01" }), /valid/);
  assert.match(loanWizardValidate(step("term-months"), { term_months: "12" }), /valid/);
  assert.match(loanWizardValidate(step("first-payment"), { first_payment_date: "2026-02-31" }), /valid/);
  assert.match(loanWizardValidate(step("payment-day"), { payment_day: "32" }), /valid/);
  assert.match(loanWizardValidate(step("progress"), { payments_made: "1.5" }), /valid/);
  assert.match(loanWizardValidate(step("extra-payment"), { extra_payment: "0.001" }), /valid/);
  assert.equal(loanWizardValidate(step("property-costs"), {}), "");
});

test("wizard payload uses existing personal and mortgage calculation schema", () => {
  const common = { title: "  Example  ", interest: "3.5", years: "20", term_months: "6", first_payment_date: "2026-01-01", payment_day: "1", payments_made: "0" };
  const personal = loanWizardPayload({ ...common, loan_type: "personal", principal: "10000", property_tax_annual: "999" });
  assert.equal(personal.title, "Example");
  assert.equal(personal.details.property_price, "10000");
  assert.equal(personal.details.principal, "10000");
  assert.equal(personal.details.down_payment, "0");
  assert.equal(personal.details.property_tax_annual, "");
  assert.equal(personal.details.payments_made, "0");
  assert.ok(loanCalculate(personal.details));
  const mortgage = loanWizardPayload({ ...common, loan_type: "mortgage", property_price: "250000", down_payment: "50000", monthly_rent: "2000" });
  assert.equal(mortgage.details.principal, "200000");
  assert.equal(loanCalculate(mortgage.details).monthlyRent, 2000);
  assert.equal(loanWizardPayload({ ...common, loan_type: "mortgage", property_price: "0.30", down_payment: "0.10" }).details.principal, "0.2");
});

function wizardHarness(onSave = async () => {}) {
  class Element {
    constructor(tag, className = "", textContent = "") {
      Object.assign(this, { tag, className, textContent, children: [], handlers: {}, attributes: {} });
    }
    append(...children) { children.forEach((child) => { child.parent = this; this.children.push(child); }); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { (this.handlers[name] ||= []).push(callback); }
    fire(name) { for (const callback of this.handlers[name] || []) callback({ preventDefault() {} }); }
    focus() {}
    remove() {
      this.removed = true;
      if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this);
    }
    close() { this.fire("close"); }
    querySelector(selector) { return this.find((node) => selector === "input" && node.tag === "input"); }
    querySelectorAll(selector) {
      const results = [];
      this.walk((node) => { if (selector === "button" && node.tag === "button") results.push(node); });
      return results;
    }
    walk(fn) { fn(this); this.children.forEach((child) => child.walk(fn)); }
    find(predicate) { let found; this.walk((node) => { if (!found && predicate(node)) found = node; }); return found; }
  }
  const body = new Element("body");
  let saved;
  const context = {
    document: { body, createElement: (tag) => new Element(tag) },
    TextEncoder,
    el: (tag, name, text) => new Element(tag, name, text),
    showAppDialog() {},
    save: async (loan) => { await onSave(loan); saved = loan; }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/loans.js"), "utf8"), context);
  context.openLoanEditor();
  const dialog = body.children[0], form = dialog.children[0];
  const find = (predicate) => form.find(predicate);
  const input = (name, value) => {
    const node = find((entry) => entry.tag === "input" && entry.name === name && (entry.type !== "radio" || entry.value === value));
    assert.ok(node, `missing ${name}`);
    if (node.type !== "radio") node.value = value;
    node.fire(node.type === "radio" ? "change" : "input");
  };
  const click = (text) => {
    const button = find((entry) => entry.tag === "button" && entry.textContent === text);
    assert.ok(button, `missing ${text}`);
    button.fire("click");
  };
  return { form, dialog, find, input, click, submit: () => form.fire("submit"), reopen: () => context.openLoanEditor(), body, get saved() { return saved; } };
}

test("wizard navigates, retains branch drafts, validates, skips, and saves once", async () => {
  const h = wizardHarness();
  h.submit();
  assert.match(h.find((node) => node.className === "loan-error").textContent, /loan type/);
  assert.equal(h.dialog.attributes["aria-labelledby"], "loan-wizard-heading");
  h.reopen();
  assert.equal(h.body.children.length, 1);
  h.input("loan_type", "mortgage");
  assert.ok(h.find((node) => node.name === "title"));
  h.input("title", "Home"); h.submit();
  h.input("property_price", "250000"); h.submit();
  h.input("down_payment", "50000"); h.submit();
  h.input("interest", "4"); h.submit();
  h.click("Back"); h.click("Back"); h.click("Back");
  assert.equal(h.find((node) => node.name === "property_price").value, "250000");
  h.click("Back"); h.click("Back");
  h.input("loan_type", "personal"); h.submit();
  h.input("principal", "12000"); h.submit();
  assert.equal(h.find((node) => node.name === "interest").value, "4");
  h.submit(); h.submit(); h.submit(); h.submit(); h.submit();
  assert.ok(h.find((node) => node.textContent === "Step 9 of 10 · Optional"));
  h.click("Skip");
  h.click("Skip");
  await new Promise(setImmediate);
  assert.equal(h.saved.details.loan_type, "personal");
  assert.equal(h.saved.details.principal, "12000");
  assert.equal(h.saved.details.property_price, "12000");
  assert.equal(h.dialog.removed, true);
  h.reopen();
  assert.equal(h.body.children.length, 1);
  assert.notEqual(h.body.children[0], h.dialog);
});

test("wizard rechecks down payment after editing the purchase price", () => {
  const h = wizardHarness();
  h.input("loan_type", "mortgage");
  h.input("title", "Home"); h.submit();
  h.input("property_price", "300000"); h.submit();
  h.input("down_payment", "60000"); h.submit();
  h.click("Back"); h.click("Back");
  h.input("property_price", "50000"); h.submit();
  h.submit();
  assert.match(h.find((node) => node.className === "loan-error").textContent, /less than/);
  h.input("down_payment", "10000"); h.submit();
  assert.ok(h.find((node) => node.name === "interest"));
});

test("wizard prevents a second save while the first is pending", async () => {
  let resolveSave;
  let calls = 0;
  const h = wizardHarness(() => {
    calls++;
    return new Promise((resolve) => { resolveSave = resolve; });
  });
  h.input("loan_type", "personal");
  h.input("title", "Loan"); h.submit();
  h.input("principal", "10000"); h.submit();
  h.input("interest", "3"); h.submit();
  h.submit(); h.submit(); h.submit(); h.submit();
  h.click("Skip");
  h.submit(); h.submit();
  assert.equal(calls, 1);
  resolveSave();
  await new Promise(setImmediate);
  assert.equal(h.dialog.removed, true);
});

test("mortgage wizard retains optional values, validates them, and retries failed saves", async () => {
  let calls = 0;
  const h = wizardHarness(async () => { if (++calls === 1) throw new Error("Save failed"); });
  h.input("loan_type", "mortgage");
  h.input("title", "Home"); h.submit();
  h.input("property_price", "300000"); h.submit();
  h.input("down_payment", "60000"); h.submit();
  h.input("interest", "3"); h.submit();
  h.submit(); h.submit(); h.submit(); h.submit();
  assert.ok(h.find((node) => node.textContent === "Step 10 of 12 · Optional"));
  h.input("property_tax_annual", "-5"); h.submit();
  assert.match(h.find((node) => node.className === "loan-error").textContent, /valid/);
  h.input("property_tax_annual", "2400"); h.input("monthly_rent", "1800"); h.submit();
  h.click("Back");
  assert.equal(h.find((node) => node.name === "property_tax_annual").value, "2400");
  h.submit();
  h.input("payments_made", "5"); h.submit();
  h.input("extra_payment", "100"); h.submit();
  await new Promise(setImmediate);
  assert.equal(h.find((node) => node.className === "loan-error").textContent, "Save failed");
  assert.equal(h.dialog.removed, undefined);
  h.submit();
  await new Promise(setImmediate);
  assert.equal(calls, 2);
  assert.equal(h.saved.details.principal, "240000");
  assert.equal(h.saved.details.property_tax_annual, "2400");
  assert.equal(h.saved.details.monthly_rent, "1800");
  assert.equal(h.saved.details.payments_made, "5");
  assert.equal(h.saved.details.extra_payment, "100");
  assert.ok(loanCalculate(h.saved.details));
});

test("loan chart reveals each segment on hover or focus and places progress before costs", () => {
  class Element {
    constructor(tag, className = "", textContent = "") {
      Object.assign(this, { tag, className, textContent, children: [], handlers: {}, attributes: {} });
      this.style = { setProperty() {} };
      this.classList = {
        toggle: (name, enabled) => {
          const names = new Set(this.className.split(" ").filter(Boolean));
          if (enabled) names.add(name); else names.delete(name);
          this.className = [...names].join(" ");
        }
      };
    }
    append(...children) { this.children.push(...children); }
    setAttribute(name, value) { this.attributes[name] = value; if (name === "class") this.className = value; }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    fire(name) { this.handlers[name](); }
    find(predicate) {
      if (predicate(this)) return this;
      for (const child of this.children) {
        const found = child.find(predicate);
        if (found) return found;
      }
    }
  }
  const context = {
    document: { createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag) },
    el: (tag, name, text) => new Element(tag, name, text),
    holdButton: () => new Element("button")
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve("../public/loans.js"), "utf8"), context);
  const item = { id: "home", title: "Home", details: details({ interest: "4", payments_made: "0" }) };
  const property = context.loanProperty(item);
  const hasClass = (name) => (node) => node.className.split(" ").includes(name);
  const center = property.find(hasClass("loan-donut-center"));
  const principal = property.find(hasClass("loan-donut-principal"));
  const interest = property.find(hasClass("loan-donut-interest"));
  const legend = property.find(hasClass("loan-analysis-legend"));
  assert.equal(legend.children[0].children.length, 1);
  assert.equal(legend.children[1].children.length, 1);
  assert.equal(center.children[2].textContent, "");
  interest.fire("pointerenter");
  assert.equal(center.children[1].textContent, "Interest");
  assert.match(center.children[0].textContent, /^\d+\.\d%$/);
  assert.match(center.children[2].textContent, /^€/);
  assert.ok(interest.className.includes("is-active"));
  interest.fire("pointerleave");
  principal.fire("focus");
  assert.equal(center.children[1].textContent, "Principal");
  assert.match(center.children[2].textContent, /^€/);
  interest.fire("pointerenter");
  assert.equal(center.children[1].textContent, "Interest");
  interest.fire("pointerleave");
  assert.equal(center.children[1].textContent, "Principal");
  principal.fire("blur");
  assert.equal(center.children[2].textContent, "");
  assert.ok(property.children.findIndex(hasClass("loan-progress-panel")) < property.children.findIndex(hasClass("loan-cost-details")));
  assert.equal(property.find(hasClass("loan-summary")).children.length, 4);
  const info = property.find((node) => node.tag === "summary" && node.attributes["aria-label"] === "About Loan-to-value");
  assert.ok(info);
  assert.match(property.find(hasClass("loan-summary")).children[3].children[2].children[1].textContent, /purchase price/);
  const option = (root, text) => root.find((node) => node.tag === "button" && node.textContent === text);
  assert.equal(option(property, "Next payment").attributes["aria-pressed"], "true");
  assert.match(property.find(hasClass("loan-chart-caption")).textContent, /installment 1/);
  const firstInterest = interest.attributes["aria-label"];
  option(property, "Full loan").fire("click");
  assert.equal(option(property, "Full loan").attributes["aria-pressed"], "true");
  assert.notEqual(interest.attributes["aria-label"], firstInterest);
  option(property, "Next payment").fire("click");
  const afterPayment = context.loanProperty({ ...item, details: { ...item.details, payments_made: "1" } });
  assert.match(afterPayment.find(hasClass("loan-chart-caption")).textContent, /installment 2/);
  assert.notEqual(afterPayment.find(hasClass("loan-donut-interest")).attributes["aria-label"], firstInterest);
  const paid = context.loanProperty({ ...item, details: { ...item.details, payments_made: "120" } });
  assert.equal(paid.find(hasClass("loan-donut-center")).children[0].textContent, "Paid off");
  assert.equal(paid.find(hasClass("loan-donut-interest")).attributes.tabindex, "-1");
  option(paid, "Full loan").fire("click");
  assert.match(paid.find(hasClass("loan-chart-caption")).textContent, /full loan/i);
  assert.notEqual(paid.find(hasClass("loan-donut-center")).children[0].textContent, "Paid off");
});
