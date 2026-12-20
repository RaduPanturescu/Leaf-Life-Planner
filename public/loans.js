"use strict";

const loanCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

function loanAmount(value, fallback = 0) {
  if (value === undefined || value === null || value === "") return fallback;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000_000_000 ? amount : null;
}

function loanDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function loanParseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return loanDateKey(date) === value ? date : null;
}

function loanPaymentDate(firstDate, paymentDay, period) {
  const month = new Date(firstDate.getFullYear(), firstDate.getMonth() + period, 1);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return new Date(month.getFullYear(), month.getMonth(), Math.min(paymentDay, lastDay));
}

function loanMonthlyPayment(principal, annualRate, periods) {
  if (!(principal > 0) || !(periods > 0) || annualRate < 0) return null;
  const rate = annualRate / 1200;
  return rate === 0 ? principal / periods : principal * rate / (1 - Math.pow(1 + rate, -periods));
}

function loanCalculate(details, asOf = new Date()) {
  const propertyPrice = loanAmount(details.property_price, loanAmount(details.principal));
  const downPayment = loanAmount(details.down_payment) ?? 0;
  const principal = propertyPrice === null ? null : Math.round((propertyPrice - downPayment) * 100) / 100;
  const annualRate = Number(details.interest);
  const years = Number(details.years);
  const termMonths = details.term_months === undefined || details.term_months === "" ? 0 : Number(details.term_months);
  const periods = details.term_months === undefined || details.term_months === ""
    ? Math.round(years * 12)
    : Math.round(years) * 12 + termMonths;
  const firstDate = loanParseDate(details.first_payment_date);
  const paymentDay = Number(details.payment_day || firstDate?.getDate() || 1);
  const extraPayment = loanAmount(details.extra_payment) ?? 0;
  const propertyTaxAnnual = loanAmount(details.property_tax_annual) ?? 0;
  const insuranceAnnual = loanAmount(details.home_insurance_annual) ?? 0;
  const pmiMonthly = loanAmount(details.pmi_monthly) ?? 0;
  const hoaMonthly = loanAmount(details.hoa_monthly) ?? 0;
  const maintenanceMonthly = loanAmount(details.maintenance_monthly) ?? 0;
  const closingCosts = loanAmount(details.closing_costs) ?? 0;
  const monthlyRent = loanAmount(details.monthly_rent) ?? 0;
  if (principal === null || principal <= 0 || downPayment > (propertyPrice ?? 0)
    || !Number.isFinite(annualRate) || annualRate < 0 || annualRate > 100
    || !Number.isFinite(years) || years <= 0 || years > 100
    || !Number.isInteger(termMonths) || termMonths < 0 || termMonths > 11
    || !firstDate || !Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31
    || [extraPayment, propertyTaxAnnual, insuranceAnnual, pmiMonthly, hoaMonthly, maintenanceMonthly, closingCosts, monthlyRent].some((value) => value === null)) {
    return null;
  }
  const basePayment = loanMonthlyPayment(principal, annualRate, periods);
  if (basePayment === null || !Number.isFinite(basePayment)) return null;
  const basePaymentCents = Math.round(basePayment * 100);
  const extraPaymentCents = Math.round(extraPayment * 100);
  const rate = annualRate / 1200;
  let balanceCents = Math.round(principal * 100);
  const schedule = [];
  for (let period = 0; period < periods && balanceCents > 0; period++) {
    const interestCents = Math.round(balanceCents * rate);
    const paymentCents = Math.min(balanceCents + interestCents, basePaymentCents + extraPaymentCents);
    const principalCents = paymentCents - interestCents;
    if (principalCents <= 0) return null;
    balanceCents = Math.max(0, balanceCents - principalCents);
    const date = loanPaymentDate(firstDate, paymentDay, period);
    schedule.push({
      number: period + 1,
      date,
      dateKey: loanDateKey(date),
      payment: paymentCents / 100,
      principal: principalCents / 100,
      interest: interestCents / 100,
      balance: balanceCents / 100
    });
  }
  const recurringCosts = propertyTaxAnnual / 12 + insuranceAnnual / 12 + pmiMonthly + hoaMonthly + maintenanceMonthly;
  const explicitPayments = details.payments_made !== undefined && details.payments_made !== "";
  const paymentsMade = explicitPayments
    ? Math.min(schedule.length, Math.max(0, Math.floor(Number(details.payments_made))))
    : schedule.filter((payment) => payment.dateKey <= loanDateKey(asOf)).length;
  const paidSchedule = schedule.slice(0, paymentsMade);
  const currentBalance = paidSchedule.length ? paidSchedule[paidSchedule.length - 1].balance : principal;
  const principalPaid = principal - currentBalance;
  const interestPaid = paidSchedule.reduce((total, payment) => total + payment.interest, 0);
  const totalInterest = schedule.reduce((total, payment) => total + payment.interest, 0);
  const totalPrincipal = schedule.reduce((total, payment) => total + payment.principal, 0);
  const monthlyPayment = basePayment + extraPayment;
  const monthlyAllIn = monthlyPayment + recurringCosts;
  const cashToClose = downPayment + closingCosts;
  const grossYield = propertyPrice > 0 ? monthlyRent * 12 / propertyPrice * 100 : 0;
  const annualNetOperatingIncome = monthlyRent * 12 - propertyTaxAnnual - insuranceAnnual - (pmiMonthly + hoaMonthly + maintenanceMonthly) * 12;
  const capRate = propertyPrice > 0 ? annualNetOperatingIncome / propertyPrice * 100 : 0;
  const annualCashFlow = (monthlyRent - monthlyAllIn) * 12;
  const cashOnCash = cashToClose > 0 ? annualCashFlow / cashToClose * 100 : 0;
  return {
    propertyPrice, downPayment, principal, downPaymentPercent: propertyPrice ? downPayment / propertyPrice * 100 : 0,
    annualRate, years, termMonths, periods, paymentDay, firstDate, schedule, paymentsMade, explicitPayments,
    basePayment, extraPayment, monthlyPayment, propertyTaxMonthly: propertyTaxAnnual / 12,
    insuranceMonthly: insuranceAnnual / 12, pmiMonthly, hoaMonthly, maintenanceMonthly, recurringCosts,
    monthlyAllIn, closingCosts, cashToClose, currentBalance, principalPaid, interestPaid,
    progressPercent: principal > 0 ? principalPaid / principal * 100 : 0,
    totalInterest, totalPrincipal, totalRepaid: totalPrincipal + totalInterest,
    monthlyRent, monthlyCashFlow: monthlyRent - monthlyAllIn, grossYield, capRate, annualCashFlow, cashOnCash
  };
}

function loanMoney(value) {
  return loanCurrency.format(value);
}

function loanDateLabel(date) {
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function loanInput(form, labelText, name, value, options = {}) {
  const label = el("label", options.full ? "loan-field-full" : "", labelText);
  const input = document.createElement("input");
  input.name = name;
  input.type = options.type || "number";
  input.value = value ?? "";
  input.required = !!options.required;
  if (input.type === "number") {
    input.min = options.min ?? "0";
    input.max = options.max ?? "1000000000000";
    input.step = options.step ?? "0.01";
  }
  if (options.type === "date") input.required = true;
  label.append(input);
  form.append(label);
  return input;
}

function loanSelect(form, labelText, name, value, choices) {
  const label = el("label", "", labelText);
  const select = document.createElement("select");
  select.name = name;
  choices.forEach(([choice, text]) => {
    const option = el("option", "", text);
    option.value = choice;
    select.append(option);
  });
  select.value = value;
  label.append(select);
  form.append(label);
  return select;
}

function loanMetric(label, value, detail = "") {
  const card = el("div", "loan-metric");
  card.append(el("span", "", label), el("strong", "", value));
  if (detail) card.append(el("small", "", detail));
  return card;
}

function renderLoans(items) {
  const container = document.querySelector("#list-items");
  if (!container) return;
  const root = el("div", "loan-dashboard");
  if (!items.length) {
    const empty = el("section", "loan-empty");
    empty.append(el("div", "loan-empty-icon", "⌂"), el("h3", "", "No loans yet"));
    root.append(empty);
  } else {
    items.forEach((item) => root.append(loanProperty(item)));
  }
  root.append(el("p", "loan-disclaimer", "Estimates only."));
  container.replaceChildren(root);
  const count = document.querySelector("#list-count");
  if (count) count.textContent = `${items.length} ${items.length === 1 ? "loan" : "loans"}`;
}

function loanButton(label, action, className = "loan-button") {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function loanProperty(item) {
  const details = item.details || {};
  const nextMonth = new Date();
  nextMonth.setDate(1);
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  const calculation = loanCalculate({
    ...details,
    first_payment_date: details.first_payment_date || item.date || loanDateKey(nextMonth),
    payment_day: details.payment_day || "1"
  });
  const property = el("article", "loan-property");
  const header = el("header", "loan-property-head");
  const title = el("div", "");
  title.append(el("p", "loan-kicker", (details.loan_type || "mortgage").replace(/^\w/, (letter) => letter.toUpperCase())), el("h3", "", item.title));
  const actions = el("div", "loan-property-actions");
  actions.append(loanButton("Edit", () => openLoanEditor(item)), loanButton("Delete", async () => {
    if (!confirm(`Delete the analysis for "${item.title}"?`)) return;
    try { await remove(item); } catch (error) { showNotice(error.message); }
  }, "loan-button loan-delete"));
  header.append(title, actions);
  property.append(header);
  if (!calculation) {
    property.append(el("p", "loan-error", "Incomplete details. Edit to fix."));
    return property;
  }
  const primary = el("div", "loan-primary-layout");
  const chartPanel = el("section", "loan-analysis-panel loan-chart-panel");
  chartPanel.append(el("h4", "", "Principal vs. interest"));
  const principalShare = calculation.totalRepaid ? calculation.totalPrincipal / calculation.totalRepaid * 100 : 100;
  const donut = el("div", "loan-donut");
  donut.style.background = `conic-gradient(#25866f 0 ${principalShare}%, #efad78 ${principalShare}% 100%)`;
  const donutCenter = el("div", "loan-donut-center");
  donutCenter.append(el("strong", "", `${principalShare.toFixed(0)}%`), el("span", "", "principal"));
  donut.append(donutCenter);
  const legend = el("div", "loan-analysis-legend");
  [["Principal", calculation.totalPrincipal, "loan-legend-principal"], ["Interest", calculation.totalInterest, "loan-legend-interest"]].forEach(([label, amount, className]) => {
    const row = el("div", "loan-legend-row");
    const share = calculation.totalRepaid ? amount / calculation.totalRepaid * 100 : 0;
    row.append(el("span", className, label), el("strong", "", loanMoney(amount)), el("small", "", `${share.toFixed(1)}%`));
    legend.append(row);
  });
  chartPanel.append(donut, legend);

  const summary = el("div", "loan-summary");
  summary.append(
    loanMetric("Monthly payment", loanMoney(calculation.monthlyPayment)),
    loanMetric("Monthly total", loanMoney(calculation.monthlyAllIn)),
    loanMetric("Cash to close", loanMoney(calculation.cashToClose)),
    loanMetric("Loan-to-value", `${(calculation.principal / calculation.propertyPrice * 100).toFixed(1)}%`)
  );
  primary.append(chartPanel, summary);
  property.append(primary);

  const costsDetails = document.createElement("details");
  costsDetails.className = "loan-collapsible";
  costsDetails.append(el("summary", "", "Monthly cost breakdown"));
  const costs = el("section", "loan-costs");
  const costRows = [
    ["Principal & interest", calculation.monthlyPayment, "loan-cost-principal"],
    ["Property tax", calculation.propertyTaxMonthly, "loan-cost-tax"],
    ["Home insurance", calculation.insuranceMonthly, "loan-cost-insurance"],
    ["Mortgage insurance (PMI)", calculation.pmiMonthly, "loan-cost-pmi"],
    ["HOA fees", calculation.hoaMonthly, "loan-cost-hoa"],
    ["Maintenance reserve", calculation.maintenanceMonthly, "loan-cost-maintenance"]
  ];
  costRows.forEach(([label, amount, className]) => {
    const row = el("div", "loan-cost-row");
    row.append(el("span", "", label), el("strong", "", loanMoney(amount)));
    costs.append(row);
  });
  if (calculation.monthlyRent > 0) {
    const rent = el("div", "loan-rent-result");
    rent.append(el("span", "", "Estimated rent minus monthly costs"), el("strong", "", loanMoney(calculation.monthlyCashFlow)));
    costs.append(rent);
  }
  costsDetails.append(costs);
  property.append(costsDetails);

  const progressPanel = el("section", "loan-progress-panel");
  progressPanel.append(el("h4", "", "Repayment progress"));
  const progressCaption = calculation.explicitPayments
    ? `${calculation.paymentsMade} of ${calculation.schedule.length} entered`
    : `${calculation.paymentsMade} of ${calculation.schedule.length} due`;
  progressPanel.append(el("p", "loan-muted", progressCaption));
  const progress = document.createElement("progress");
  progress.max = 100;
  progress.value = calculation.progressPercent;
  progress.setAttribute("aria-label", `${calculation.progressPercent.toFixed(1)} percent of principal repaid`);
  progressPanel.append(progress);
  const progressMetrics = el("div", "loan-progress-metrics");
  progressMetrics.append(
    loanMetric("Principal paid", loanMoney(calculation.principalPaid), `${calculation.progressPercent.toFixed(1)}%`),
    loanMetric("Balance", loanMoney(calculation.currentBalance))
  );
  progressPanel.append(progressMetrics);
  const interestDetails = document.createElement("details");
  interestDetails.className = "loan-collapsible loan-interest-details";
  interestDetails.append(el("summary", "", "Interest details"));
  const interestMetrics = el("div", "loan-progress-metrics");
  interestMetrics.append(
    loanMetric("Interest paid", loanMoney(calculation.interestPaid)),
    loanMetric("Total interest", loanMoney(calculation.totalInterest)),
    loanMetric("Remaining interest", loanMoney(Math.max(0, calculation.totalInterest - calculation.interestPaid)))
  );
  interestDetails.append(interestMetrics);
  progressPanel.append(interestDetails, el("p", "loan-muted", "Assumes all due payments were made. Edit to set actual payments."));
  property.append(progressPanel);

  if (calculation.monthlyRent > 0) {
    const investmentDetails = document.createElement("details");
    investmentDetails.className = "loan-collapsible";
    investmentDetails.append(el("summary", "", "Rental analysis"));
    const investment = el("section", "loan-investment");
    const metrics = el("div", "loan-investment-metrics");
    metrics.append(
      loanMetric("Gross yield", `${calculation.grossYield.toFixed(2)}%`),
      loanMetric("Operating yield", `${calculation.capRate.toFixed(2)}%`),
      loanMetric("Annual cash flow", loanMoney(calculation.annualCashFlow)),
      loanMetric("Cash-on-cash", `${calculation.cashOnCash.toFixed(2)}%`)
    );
    investment.append(metrics);
    investmentDetails.append(investment);
    property.append(investmentDetails);
  }

  const scheduleDetails = document.createElement("details");
  scheduleDetails.className = "loan-collapsible loan-schedule";
  const scheduleSummary = document.createElement("summary");
  scheduleSummary.textContent = `Payment schedule · ${calculation.schedule.length}`;
  scheduleDetails.append(scheduleSummary);
  const scheduleWrap = el("div", "loan-schedule-wrap");
  const table = document.createElement("table");
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  ["#", "Payment date", "Status", "Total due", "Principal", "Interest", "Balance after payment"].forEach((label) => {
    const cell = el("th", "", label);
    cell.scope = "col";
    headerRow.append(cell);
  });
  head.append(headerRow);
  const body = document.createElement("tbody");
  calculation.schedule.forEach((payment, index) => {
    const row = document.createElement("tr");
    const isPaid = index < calculation.paymentsMade;
    const paymentTotal = payment.payment + calculation.recurringCosts;
    [String(payment.number), loanDateLabel(payment.date), isPaid ? "Estimated paid" : "Upcoming", loanMoney(paymentTotal), loanMoney(payment.principal), loanMoney(payment.interest), loanMoney(payment.balance)].forEach((value) => {
      row.append(el("td", "", value));
    });
    body.append(row);
  });
  table.append(head, body);
  scheduleWrap.append(table);
  scheduleDetails.append(scheduleWrap);
  property.append(scheduleDetails);
  return property;
}

function openLoanEditor(item = null) {
  const details = item?.details || {};
  const dialog = el("dialog", "loan-dialog");
  const form = document.createElement("form");
  form.append(el("div", "loan-dialog-heading", `${item ? "Edit" : "Add"} loan`));
  loanInput(form, "Property or loan name", "title", item?.title || "", { type: "text", required: true, full: true });
  loanSelect(form, "Loan type", "loan_type", details.loan_type || "mortgage", [["mortgage", "Mortgage"], ["auto", "Auto loan"], ["personal", "Personal loan"]]);
  loanInput(form, "Property / purchase price (€)", "property_price", details.property_price ?? details.principal ?? "", { required: true, min: "0.01" });
  loanInput(form, "Down payment (€)", "down_payment", details.down_payment ?? "0");
  loanInput(form, "Annual interest rate (%)", "interest", details.interest ?? "", { required: true, max: "100", step: "0.001" });
  const oldYears = Number(details.years || 30);
  const years = details.term_months === undefined ? Math.floor(oldYears) : Number(details.years);
  const months = details.term_months === undefined ? Math.round((oldYears - years) * 12) : Number(details.term_months);
  loanInput(form, "Term (years)", "years", years, { required: true, min: "1", max: "100", step: "1" });
  loanInput(form, "Additional term (months)", "term_months", months, { max: "11", step: "1" });
  const nextMonth = new Date(); nextMonth.setDate(1); nextMonth.setMonth(nextMonth.getMonth() + 1);
  const defaultPaymentDate = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}-${String(Math.min(Number(details.payment_day) || 1, new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate())).padStart(2, "0")}`;
  const firstPaymentDate = details.first_payment_date || item?.date || defaultPaymentDate;
  const defaultPaymentDay = loanParseDate(firstPaymentDate)?.getDate() || 1;
  loanInput(form, "First payment date", "first_payment_date", firstPaymentDate, { type: "date" });
  loanInput(form, "Payment day each month", "payment_day", details.payment_day || defaultPaymentDay, { required: true, min: "1", max: "31", step: "1" });
  form.append(el("h3", "loan-form-subhead loan-field-full", "Property costs & rent"));
  loanInput(form, "Annual property tax (€)", "property_tax_annual", details.property_tax_annual ?? "0");
  loanInput(form, "Annual home insurance (€)", "home_insurance_annual", details.home_insurance_annual ?? "0");
  loanInput(form, "Monthly mortgage insurance / PMI (€)", "pmi_monthly", details.pmi_monthly ?? "0");
  loanInput(form, "Monthly HOA fees (€)", "hoa_monthly", details.hoa_monthly ?? "0");
  loanInput(form, "Monthly maintenance reserve (€)", "maintenance_monthly", details.maintenance_monthly ?? "0");
  loanInput(form, "Closing costs (€)", "closing_costs", details.closing_costs ?? "0");
  loanInput(form, "Monthly extra principal (€)", "extra_payment", details.extra_payment ?? "0");
  loanInput(form, "Expected monthly rent (€), optional", "monthly_rent", details.monthly_rent ?? "0");
  loanInput(form, "Payments already made (optional)", "payments_made", details.payments_made ?? "", { min: "0", max: "1200", step: "1" });
  const error = el("p", "loan-error"); error.setAttribute("role", "alert");
  const actions = el("div", "loan-dialog-actions");
  if (item) actions.append(loanButton("Delete", async () => {
    if (!confirm(`Delete the analysis for "${item.title}"?`)) return;
    try { await remove(item); dialog.close(); } catch (failure) { error.textContent = failure.message; }
  }, "loan-button loan-delete"));
  actions.append(loanButton("Cancel", () => dialog.close()));
  const submit = el("button", "loan-button loan-primary", "Save analysis");
  submit.type = "submit";
  actions.append(submit);
  form.append(error, actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    const values = new FormData(form);
    const title = String(values.get("title")).trim();
    const numericFields = ["property_price", "down_payment", "interest", "years", "term_months", "payment_day", "property_tax_annual", "home_insurance_annual", "pmi_monthly", "hoa_monthly", "maintenance_monthly", "closing_costs", "extra_payment", "monthly_rent", "payments_made"];
    if (!title) { error.textContent = "Enter a property or loan name."; return; }
    if (numericFields.some((key) => String(values.get(key)).trim() !== "" && !Number.isFinite(Number(values.get(key))))) {
      error.textContent = "Enter valid numbers in the loan details."; return;
    }
    if (Number(values.get("down_payment")) > Number(values.get("property_price"))) {
      error.textContent = "The down payment cannot exceed the purchase price."; return;
    }
    if (!loanParseDate(values.get("first_payment_date"))) {
      error.textContent = "Enter a valid first payment date."; return;
    }
    const detailsToSave = Object.fromEntries(numericFields.map((key) => [key, String(values.get(key) || "")]));
    detailsToSave.loan_type = String(values.get("loan_type"));
    detailsToSave.first_payment_date = String(values.get("first_payment_date"));
    detailsToSave.principal = String(Number(values.get("property_price")) - Number(values.get("down_payment")));
    const calculation = loanCalculate(detailsToSave);
    if (!calculation) { error.textContent = "Check the price, rate, and term."; return; }
    submit.disabled = true;
    const loan = {
      ...(item || {}),
      kind: "loan",
      title,
      date: null,
      priority: item?.priority || "medium",
      notes: "",
      completed: false,
      details: detailsToSave
    };
    try {
      await save(loan);
      dialog.close();
    } catch (failure) {
      error.textContent = failure.message;
      submit.disabled = false;
    }
  });
  dialog.showModal();
  form.elements.title.focus();
}

if (typeof module !== "undefined" && module.exports) module.exports = { loanCalculate, loanPaymentDate };
