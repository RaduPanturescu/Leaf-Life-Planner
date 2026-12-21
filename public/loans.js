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
  if (period === 0) return new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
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
    const paymentCents = period === periods - 1 ? balanceCents + interestCents
      : Math.min(balanceCents + interestCents, basePaymentCents + extraPaymentCents);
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
  const principalPaid = (Math.round(principal * 100) - Math.round(currentBalance * 100)) / 100;
  const interestPaid = paidSchedule.reduce((total, payment) => total + Math.round(payment.interest * 100), 0) / 100;
  const totalInterest = schedule.reduce((total, payment) => total + Math.round(payment.interest * 100), 0) / 100;
  const totalPrincipal = schedule.reduce((total, payment) => total + Math.round(payment.principal * 100), 0) / 100;
  const monthlyPayment = (basePaymentCents + extraPaymentCents) / 100;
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
    basePayment: basePaymentCents / 100, extraPayment, monthlyPayment, propertyTaxMonthly: propertyTaxAnnual / 12,
    insuranceMonthly: insuranceAnnual / 12, pmiMonthly, hoaMonthly, maintenanceMonthly, recurringCosts,
    monthlyAllIn, closingCosts, cashToClose, currentBalance, principalPaid, interestPaid,
    progressPercent: principal > 0 ? principalPaid / principal * 100 : 0,
    totalInterest, totalPrincipal, totalRepaid: totalPrincipal + totalInterest,
    monthlyRent, monthlyCashFlow: monthlyRent - monthlyAllIn, grossYield, capRate, annualCashFlow, cashOnCash
  };
}

function loanItemDetails(item, asOf = new Date()) {
  const nextMonth = new Date(asOf.getFullYear(), asOf.getMonth() + 1, 1);
  return {
    ...item.details,
    first_payment_date: item.details?.first_payment_date || item.date || loanDateKey(nextMonth),
    payment_day: item.details?.payment_day || "1"
  };
}

function loanBaseline(item, asOf = new Date()) {
  const details = loanItemDetails(item, asOf);
  const calculation = loanCalculate(details, asOf);
  if (!calculation) return null;
  return { ...item, details: { ...details, payments_made: String(calculation.paymentsMade) } };
}

const loanCalculationCache = new WeakMap();
function loanItemCalculation(item) {
  if (item.loanBaselinePending) return null;
  if (!loanCalculationCache.has(item)) loanCalculationCache.set(item, loanCalculate(loanItemDetails(item)));
  return loanCalculationCache.get(item);
}

function loanInstallmentUpdate(item, number) {
  const calculation = loanItemCalculation(item);
  if (!calculation || !calculation.explicitPayments) throw new Error("Loan progress could not be calculated. Edit the loan and try again.");
  if (number !== calculation.paymentsMade + 1 || number > calculation.schedule.length) {
    throw new Error("Complete the earliest unpaid installment first. Paid installments cannot be undone here.");
  }
  return { ...item, details: { ...item.details, payments_made: String(number) } };
}

function loanHistoryLocked(details) {
  return details?.history_locked === "1" || Number(details?.payments_made || 0) > 0;
}

function loanTermsChanged(current, next) {
  if (next.kind !== "loan") return true;
  const normalize = (item) => {
    const d = item.details || {};
    const amount = (key, fallback = 0) => d[key] === undefined || d[key] === "" ? fallback : Number(d[key]);
    const price = amount("property_price", amount("principal", 0));
    const years = amount("years");
    const months = d.term_months === undefined || d.term_months === ""
      ? Math.round(years * 12) : Math.round(years) * 12 + amount("term_months");
    return {
      price, down: amount("down_payment"), rate: amount("interest"), months,
      day: amount("payment_day", 1), first: d.first_payment_date || item.date || "",
      extra: amount("extra_payment"), tax: amount("property_tax_annual"),
      insurance: amount("home_insurance_annual"), pmi: amount("pmi_monthly"),
      hoa: amount("hoa_monthly"), maintenance: amount("maintenance_monthly")
    };
  };
  const before = normalize(current), after = normalize(next);
  return Object.keys(before).some((key) => key !== "first" ? before[key] !== after[key]
    : !!before.first && before.first !== after.first);
}

function loanPrepareUpdate(current, next) {
  const locked = current && loanHistoryLocked(current.details);
  const unknown = current && (current.details?.payments_made === undefined || current.details.payments_made === "");
  if (current && !unknown && (next.details?.payments_made === undefined || next.details.payments_made === "")) {
    throw new Error("The recorded paid count cannot be removed. Enter a count to correct it.");
  }
  if (current && (locked || unknown) && loanTermsChanged(current, next)) {
    throw new Error("Loan terms cannot be changed after payments are recorded or before starting progress is saved. Create a new loan instead.");
  }
  if (next.kind !== "loan") return next;
  const details = { ...next.details };
  if (locked || loanHistoryLocked(details)) details.history_locked = "1";
  else delete details.history_locked;
  return { ...next, details };
}

function loanChartBreakdown(calculation, mode) {
  const payment = mode === "next" ? calculation.schedule[calculation.paymentsMade] : null;
  if (mode === "next" && !payment) return null;
  const principal = payment ? payment.principal : calculation.totalPrincipal;
  const interest = payment ? payment.interest : calculation.totalInterest;
  return { principal, interest, total: principal + interest, payment };
}

const loanChartViews = new Map();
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

function loanMetric(label, value, detail = "", explanation = "") {
  const card = el("div", "loan-metric");
  card.append(el("span", "", label), el("strong", "", value));
  if (detail) card.append(el("small", "", detail));
  if (explanation) {
    const info = document.createElement("details");
    info.className = "loan-info";
    const summary = el("summary", "", "i");
    summary.setAttribute("aria-label", `About ${label}`);
    info.append(summary, el("p", "", explanation));
    card.append(info);
  }
  return card;
}

function renderLoans(items) {
  const container = document.querySelector("#list-items");
  if (!container) return;
  const root = el("div", "loan-dashboard");
  const motionRows = [];
  if (!items.length) {
    const empty = el("section", "loan-empty");
    empty.append(el("div", "loan-empty-icon", "⌂"), el("h3", "", "No loans yet"));
    root.append(empty);
  } else {
    items.forEach((item) => {
      const property = loanProperty(item);
      root.append(property);
      motionRows.push([property, item.id]);
    });
  }
  container.replaceChildren(root);
  if (typeof animateFeedRows === "function") animateFeedRows("list:loan", motionRows);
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
  const calculation = loanItemCalculation(item);
  const property = el("article", "loan-property");
  if (item.loanBaselinePending) {
    property.append(el("h3", "", item.title), el("p", "loan-error",
      "Starting progress could not be saved, so installment status is hidden. Retry or reload if this loan changed elsewhere."));
    const retry = loanButton("Retry saving starting progress", async () => {
      retry.disabled = true;
      try { await retryLoanBaseline(item.id); }
      catch (error) { retry.disabled = false; showNotice(error.message); }
    });
    property.append(retry);
    return property;
  }
  const header = el("header", "loan-property-head");
  const title = el("div", "");
  title.append(el("p", "loan-kicker", (details.loan_type || "mortgage").replace(/^\w/, (letter) => letter.toUpperCase())), el("h3", "", item.title));
  const actions = el("div", "loan-property-actions");
  const deleteButton = holdButton("delete", async () => {
    deleteButton.disabled = true;
    try { await remove(item); } catch (error) { deleteButton.disabled = false; showNotice(error.message); }
  }, `Delete the analysis for "${item.title}"? This cannot be undone.`, "loan-delete");
  actions.append(loanButton("Edit", () => openLoanEditor(item)), deleteButton);
  header.append(title, actions);
  property.append(header);
  if (!calculation) {
    property.append(el("p", "loan-error", "Incomplete details. Edit to fix."));
    return property;
  }
  const primary = el("div", "loan-primary-layout");
  const chartPanel = el("section", "loan-analysis-panel loan-chart-panel");
  chartPanel.append(el("h4", "", "Principal vs. interest"));
  let chartMode = loanChartViews.get(item.id) || "next";
  const switcher = el("div", "loan-chart-switch");
  switcher.setAttribute("role", "group");
  switcher.setAttribute("aria-label", "Chart period");
  const nextButton = loanButton("Next payment", () => selectChart("next"), "loan-chart-option");
  const fullButton = loanButton("Full loan", () => selectChart("full"), "loan-chart-option");
  switcher.append(nextButton, fullButton);
  const chartCaption = el("p", "loan-chart-caption");
  chartCaption.setAttribute("aria-live", "polite");
  chartPanel.append(switcher, chartCaption);
  const donut = el("div", "loan-donut");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 200 200");
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", "Principal and interest breakdown");
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "g");
  ring.setAttribute("transform", "rotate(-90 100 100)");
  const donutCenter = el("div", "loan-donut-center");
  const centerShare = el("strong", "", "");
  const centerLabel = el("span", "", "");
  const centerAmount = el("small", "", "");
  donutCenter.append(centerShare, centerLabel, centerAmount);
  const legend = el("div", "loan-analysis-legend");
  const segments = [
    { label: "Principal", name: "principal" },
    { label: "Interest", name: "interest" }
  ];
  let hovered = null;
  let focused = null;
  const updateChart = () => {
    const breakdown = loanChartBreakdown(calculation, chartMode);
    const principalShare = breakdown?.total ? breakdown.principal / breakdown.total * 100 : 0;
    segments.forEach((segment, index) => {
      segment.amount = breakdown ? (index === 0 ? breakdown.principal : breakdown.interest) : 0;
      segment.share = breakdown ? (index === 0 ? principalShare : 100 - principalShare) : 0;
      const start = index === 0 ? 0 : principalShare;
      segment.circle.setAttribute("stroke-dasharray", `${segment.share} ${100 - segment.share}`);
      segment.circle.setAttribute("stroke-dashoffset", `${-start}`);
      const angle = (start + segment.share / 2) * Math.PI / 50;
      segment.circle.style.setProperty("--segment-x", `${Math.cos(angle) * 5}px`);
      segment.circle.style.setProperty("--segment-y", `${Math.sin(angle) * 5}px`);
      segment.circle.setAttribute("tabindex", segment.share > 0 ? "0" : "-1");
      segment.circle.setAttribute("aria-label", `${segment.label}: ${loanMoney(segment.amount)}, ${segment.share.toFixed(1)}%`);
    });
    const active = hovered || focused;
    const display = active || segments[0];
    centerShare.textContent = breakdown ? `${display.share.toFixed(active ? 1 : 0)}%` : "Paid off";
    centerLabel.textContent = breakdown ? display.label : "No next payment";
    centerAmount.textContent = breakdown && active ? loanMoney(display.amount) : "";
    chartCaption.textContent = chartMode === "full" ? "Estimated full loan"
      : breakdown ? `Next: installment ${breakdown.payment.number} · ${loanDateLabel(breakdown.payment.date)}` : "All installments paid";
    svg.setAttribute("aria-label", chartMode === "full" ? "Full loan principal and interest breakdown"
      : breakdown ? "Next payment principal and interest breakdown" : "No next payment; loan paid off");
    nextButton.setAttribute("aria-pressed", String(chartMode === "next"));
    fullButton.setAttribute("aria-pressed", String(chartMode === "full"));
    segments.forEach((segment) => {
      segment.circle.classList.toggle("is-active", segment === active);
      segment.row.classList.toggle("is-active", segment === active);
    });
  };
  function selectChart(mode) {
    chartMode = mode;
    if (item.id) loanChartViews.set(item.id, mode);
    hovered = focused = null;
    updateChart();
  }
  segments.forEach((segment) => {
    const { label, name } = segment;
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("class", `loan-donut-segment loan-donut-${name}`);
    circle.setAttribute("cx", "100");
    circle.setAttribute("cy", "100");
    circle.setAttribute("r", "70");
    circle.setAttribute("pathLength", "100");
    circle.setAttribute("role", "img");
    const row = el("div", `loan-legend-row loan-legend-row-${name}`);
    row.append(el("span", `loan-legend-${name}`, label));
    segment.circle = circle;
    segment.row = row;
    [circle, row].forEach((target) => {
      target.addEventListener("pointerenter", () => { if (!loanChartBreakdown(calculation, chartMode)) return; hovered = segment; updateChart(); });
      target.addEventListener("pointerleave", () => { if (hovered === segment) hovered = null; updateChart(); });
    });
    circle.addEventListener("focus", () => { focused = segment; updateChart(); });
    circle.addEventListener("blur", () => { if (focused === segment) focused = null; updateChart(); });
    ring.append(circle);
    legend.append(row);
  });
  svg.append(ring);
  donut.append(svg, donutCenter);
  updateChart();
  chartPanel.append(donut, legend);

  const summary = el("div", "loan-summary");
  summary.append(
    loanMetric("Monthly payment", loanMoney(calculation.monthlyPayment), "", "The amount you pay toward the loan and its interest each month, including any extra payment."),
    loanMetric("Monthly total", loanMoney(calculation.monthlyAllIn), "", "Your loan payment plus the monthly property costs you entered."),
    loanMetric("Cash to close", loanMoney(calculation.cashToClose), "", "The money you need upfront: your down payment plus closing costs."),
    loanMetric("Loan-to-value", `${(calculation.principal / calculation.propertyPrice * 100).toFixed(1)}%`, "", "How much of the purchase price you borrow. For example, 80% means borrowing 80 out of every 100 euros.")
  );
  primary.append(chartPanel, summary);
  property.append(primary);

  const costsDetails = document.createElement("details");
  costsDetails.className = "loan-collapsible loan-cost-details";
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

  const progressPanel = el("section", "loan-progress-panel");
  progressPanel.append(el("h4", "", "Repayment progress"));
  const progressCaption = `${calculation.paymentsMade} of ${calculation.schedule.length} paid`;
  progressPanel.append(el("p", "loan-muted", progressCaption));
  const progress = document.createElement("progress");
  progress.max = 100;
  progress.value = calculation.progressPercent;
  progress.setAttribute("aria-label", `${calculation.progressPercent.toFixed(1)} percent of principal repaid`);
  progressPanel.append(progress);
  const progressMetrics = el("div", "loan-progress-metrics");
  progressMetrics.append(
    loanMetric("Principal paid", loanMoney(calculation.principalPaid), `${calculation.progressPercent.toFixed(1)}%`, "The part of the original amount you have paid back. Interest is not included."),
    loanMetric("Balance", loanMoney(calculation.currentBalance), "", "The amount of the original loan you still need to pay back, not including future interest.")
  );
  progressPanel.append(progressMetrics);
  const interestDetails = document.createElement("details");
  interestDetails.className = "loan-collapsible loan-interest-details";
  interestDetails.append(el("summary", "", "Interest details"));
  const interestMetrics = el("div", "loan-progress-metrics");
  interestMetrics.append(
    loanMetric("Interest paid", loanMoney(calculation.interestPaid), "", "The cost of borrowing that has been paid so far."),
    loanMetric("Total interest", loanMoney(calculation.totalInterest), "", "The estimated cost of borrowing over the whole loan, based on the payment schedule."),
    loanMetric("Remaining interest", loanMoney(Math.max(0, calculation.totalInterest - calculation.interestPaid)), "", "The estimated borrowing cost still to be paid if the schedule stays the same.")
  );
  interestDetails.append(interestMetrics);
  progressPanel.append(interestDetails, el("p", "loan-muted", "Complete installments in calendar order, or edit the paid count to correct progress."));
  property.append(progressPanel, costsDetails);

  if (calculation.monthlyRent > 0) {
    const investmentDetails = document.createElement("details");
    investmentDetails.className = "loan-collapsible";
    investmentDetails.append(el("summary", "", "Rental analysis"));
    const investment = el("section", "loan-investment");
    const metrics = el("div", "loan-investment-metrics");
    metrics.append(
      loanMetric("Gross yield", `${calculation.grossYield.toFixed(2)}%`, "", "A year's rent compared with the purchase price, before costs."),
      loanMetric("Operating yield", `${calculation.capRate.toFixed(2)}%`, "", "A year's rent after property costs, compared with the purchase price. Loan payments are not included."),
      loanMetric("Annual cash flow", loanMoney(calculation.annualCashFlow), "", "A year's rent minus the loan payments and property costs you entered."),
      loanMetric("Cash-on-cash", `${calculation.cashOnCash.toFixed(2)}%`, "", "Annual cash flow compared with the upfront money you paid.")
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
    [String(payment.number), loanDateLabel(payment.date), isPaid ? "Paid" : payment.dateKey < loanDateKey(new Date()) ? "Unpaid" : "Upcoming", loanMoney(paymentTotal), loanMoney(payment.principal), loanMoney(payment.interest), loanMoney(payment.balance)].forEach((value) => {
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

// The generic Loan choice uses the existing personal-loan backend value.
const loanWizardSteps = [
  { id: "type", title: "What are you financing?", fields: [
    { name: "loan_type", type: "choice", required: true }
  ] },
  { id: "name", title: "Name your loan", fields: [
    { name: "title", label: "Loan name", type: "text", required: true }
  ] },
  { id: "amount", title: "Loan amount", types: ["personal"], fields: [
    { name: "principal", label: "Loan principal (€)", required: true, min: 0.01 }
  ] },
  { id: "purchase", title: "Property purchase", types: ["mortgage"], fields: [
    { name: "property_price", label: "Purchase price (€)", required: true, min: 0.01 }
  ] },
  { id: "down-payment", title: "Down payment", types: ["mortgage"], fields: [
    { name: "down_payment", label: "Down payment (€)" }
  ] },
  { id: "interest", title: "Interest rate", fields: [
    { name: "interest", label: "Annual interest rate (%)", required: true, max: 100, step: 0.001 }
  ] },
  { id: "term-years", title: "Loan term", fields: [
    { name: "years", label: "Term (years)", required: true, min: 1, max: 100, step: 1 }
  ] },
  { id: "term-months", title: "Additional term", fields: [
    { name: "term_months", label: "Additional term (months)", max: 11, step: 1 }
  ] },
  { id: "first-payment", title: "First payment", fields: [
    { name: "first_payment_date", label: "First payment date", type: "date", required: true }
  ] },
  { id: "payment-day", title: "Monthly payment day", fields: [
    { name: "payment_day", label: "Payment day each month", required: true, min: 1, max: 31, step: 1 }
  ] },
  { id: "property-costs", title: "Property costs", types: ["mortgage"], optional: true, fields: [
    { name: "property_tax_annual", label: "Annual property tax (€)" },
    { name: "home_insurance_annual", label: "Annual home insurance (€)" },
    { name: "pmi_monthly", label: "Monthly mortgage insurance / PMI (€)" },
    { name: "hoa_monthly", label: "Monthly HOA fees (€)" },
    { name: "maintenance_monthly", label: "Monthly maintenance reserve (€)" },
    { name: "closing_costs", label: "Closing costs (€)" },
    { name: "monthly_rent", label: "Expected monthly rent (€)" }
  ] },
  { id: "progress", title: "Payments already made", optional: true, fields: [
    { name: "payments_made", label: "Payments already made", max: 1211, step: 1 }
  ] },
  { id: "extra-payment", title: "Extra principal", optional: true, fields: [
    { name: "extra_payment", label: "Monthly extra principal (€)" }
  ] }
];

function loanWizardStepsFor(type) {
  return loanWizardSteps.filter((step) => !step.types || step.types.includes(type));
}

function loanWizardPrecisionValid(value, precision) {
  const match = /^[+-]?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(value);
  if (!match) return false;
  const whole = match[1] || "0";
  const fraction = match[2] || match[3] || "";
  const digits = (whole + fraction).replace(/0+$/, "");
  if (!digits) return true;
  const trailing = whole.length + fraction.length - digits.length;
  return fraction.length - Number(match[4] || 0) - trailing <= precision;
}

function loanWizardValidate(step, draft) {
  for (const field of step.fields) {
    const value = String(draft[field.name] ?? "").trim();
    if (!value) {
      if (field.required) return `Enter ${field.label || "a loan type"}.`;
      continue;
    }
    if (field.type === "choice") {
      if (!["personal", "mortgage"].includes(value)) return "Choose a loan type.";
    } else if (field.type === "date") {
      if (!loanParseDate(value)) return `Enter a valid ${field.label.toLowerCase()}.`;
    } else if (field.type === "text") {
      if (value.includes("\0") || new TextEncoder().encode(value).length > 200) {
        return "Loan name must be at most 200 UTF-8 bytes and contain no null characters.";
      }
    } else {
      const number = Number(value);
      if (!Number.isFinite(number) || number < (field.min ?? 0) || number > (field.max ?? 1_000_000_000_000)
        || value.length > 500 || !loanWizardPrecisionValid(value, field.step === 1 ? 0 : field.step === 0.001 ? 3 : 2)) {
        return `Enter a valid ${field.label.toLowerCase()}.`;
      }
    }
  }
  if (step.id === "down-payment" && Number(draft.down_payment || 0) >= Number(draft.property_price)) {
    return "The down payment must be less than the purchase price.";
  }
  return "";
}

function loanWizardPayload(draft) {
  const isMortgage = draft.loan_type === "mortgage";
  const price = isMortgage ? draft.property_price : draft.principal;
  const down = isMortgage ? (draft.down_payment || "0") : "0";
  const details = {
    loan_type: draft.loan_type,
    property_price: String(price),
    down_payment: String(down),
    principal: String((Math.round(Number(price) * 100) - Math.round(Number(down) * 100)) / 100),
    interest: String(draft.interest),
    years: String(draft.years),
    term_months: String(draft.term_months || ""),
    first_payment_date: String(draft.first_payment_date),
    payment_day: String(draft.payment_day)
  };
  for (const key of ["property_tax_annual", "home_insurance_annual", "pmi_monthly", "hoa_monthly", "maintenance_monthly", "closing_costs", "monthly_rent"]) {
    details[key] = isMortgage ? String(draft[key] || "") : "";
  }
  details.extra_payment = String(draft.extra_payment || "");
  details.payments_made = String(draft.payments_made || "0");
  return { kind: "loan", title: draft.title.trim(), date: null, priority: "medium", notes: "", completed: false, details };
}

let activeLoanWizard = null;
function openLoanWizard() {
  if (activeLoanWizard) return;
  const nextMonth = new Date();
  nextMonth.setDate(1);
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  const draft = { loan_type: "", years: "30", term_months: "0", first_payment_date: loanDateKey(nextMonth), payment_day: "1" };
  let stepId = "type";
  let busy = false;
  const dialog = el("dialog", "loan-dialog loan-wizard");
  activeLoanWizard = dialog;
  const form = document.createElement("form");
  form.noValidate = true;
  const heading = el("div", "loan-dialog-heading", "Add loan");
  heading.id = "loan-wizard-heading";
  dialog.setAttribute("aria-labelledby", heading.id);
  const progress = el("p", "loan-wizard-progress");
  progress.setAttribute("aria-live", "polite");
  const bar = document.createElement("progress");
  bar.className = "loan-wizard-bar";
  bar.setAttribute("aria-label", "Loan setup progress");
  const content = el("div", "loan-wizard-content");
  const error = el("p", "loan-error");
  error.setAttribute("role", "alert");
  const actions = el("div", "loan-dialog-actions");
  form.append(heading, progress, bar, content, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener("close", () => { activeLoanWizard = null; dialog.remove(); }, { once: true });
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });

  function render() {
    const steps = loanWizardStepsFor(draft.loan_type);
    const index = steps.findIndex((step) => step.id === stepId);
    const step = steps[index];
    progress.textContent = `Step ${index + 1} of ${steps.length}${step.optional ? " · Optional" : ""}`;
    bar.max = steps.length;
    bar.value = index + 1;
    content.replaceChildren(el("h2", "loan-wizard-title", step.title));
    const fields = el("div", "loan-wizard-fields");
    content.append(fields);
    step.fields.forEach((field) => {
      if (field.type === "choice") {
        const group = document.createElement("fieldset");
        group.className = "loan-wizard-choices";
        group.append(el("legend", "", "Loan type"));
        [["personal", "Loan", "Personal or other borrowing"], ["mortgage", "Mortgage", "A property purchase"]].forEach(([value, label, description]) => {
          const card = el("label", "loan-wizard-choice");
          const input = document.createElement("input");
          input.type = "radio";
          input.name = field.name;
          input.value = value;
          input.checked = draft[field.name] === value;
          input.addEventListener("change", () => { draft[field.name] = value; stepId = "name"; render(); });
          const text = el("span", "");
          text.append(el("strong", "", label), el("small", "", description));
          card.append(input, text);
          group.append(card);
        });
        fields.append(group);
      } else {
        const input = loanInput(fields, field.label, field.name, draft[field.name] ?? "", {
          type: field.type, required: field.required, min: String(field.min ?? 0),
          max: String(field.max ?? 1_000_000_000_000), step: String(field.step ?? 0.01)
        });
        input.addEventListener("input", () => { draft[field.name] = input.value; error.textContent = ""; });
      }
    });
    error.textContent = "";
    actions.replaceChildren();
    actions.append(loanButton("Cancel", () => dialog.close()));
    if (index > 0) actions.append(loanButton("Back", () => { stepId = steps[index - 1].id; render(); }));
    if (step.optional) actions.append(loanButton("Skip", () => {
      step.fields.forEach((field) => { draft[field.name] = ""; });
      if (index < steps.length - 1) { stepId = steps[index + 1].id; render(); }
      else finish();
    }));
    const next = el("button", "loan-button loan-primary", index === steps.length - 1 ? "Save analysis" : "Next");
    next.type = "submit";
    actions.append(next);
    const first = fields.querySelector("input");
    if (first) first.focus();
  }

  async function finish() {
    const steps = loanWizardStepsFor(draft.loan_type);
    for (const step of steps) {
      const message = loanWizardValidate(step, draft);
      if (message) { stepId = step.id; render(); error.textContent = message; return; }
    }
    const loan = loanWizardPayload(draft);
    const calculation = loanCalculate(loan.details);
    if (!calculation) { error.textContent = "Check the amount, rate, and term."; return; }
    if (Number(loan.details.payments_made) > calculation.schedule.length) {
      error.textContent = "The paid count exceeds the payment schedule."; return;
    }
    busy = true;
    actions.querySelectorAll("button").forEach((button) => { button.disabled = true; });
    try { await save(loan); dialog.close(); }
    catch (failure) { error.textContent = failure.message; }
    finally {
      busy = false;
      actions.querySelectorAll("button").forEach((button) => { button.disabled = false; });
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy) return;
    const steps = loanWizardStepsFor(draft.loan_type);
    const index = steps.findIndex((step) => step.id === stepId);
    const message = loanWizardValidate(steps[index], draft);
    if (message) { error.textContent = message; return; }
    if (index === steps.length - 1) { finish(); return; }
    stepId = steps[index + 1].id;
    render();
  });
  showAppDialog(dialog);
  render();
}

function openLoanEditor(item = null) {
  if (!item) { openLoanWizard(); return; }
  if (item.loanBaselinePending) { showNotice("Save the loan's starting progress or reload before editing it."); return; }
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
  loanInput(form, "Payments already made", "payments_made", details.payments_made ?? "0", { min: "0", max: "1211", step: "1", required: true });
  const error = el("p", "loan-error"); error.setAttribute("role", "alert");
  const actions = el("div", "loan-dialog-actions");
  let busy = false;
  let deleteButton;
  if (item) {
    deleteButton = holdButton("delete", async () => {
      if (busy) return;
      busy = true;
      deleteButton.disabled = true;
      cancel.disabled = submit.disabled = true;
      try { await remove(item); dialog.close(); }
      catch (failure) { error.textContent = failure.message; }
      finally { busy = false; deleteButton.disabled = cancel.disabled = submit.disabled = false; }
    }, `Delete the analysis for "${item.title}"? This cannot be undone.`, "loan-delete");
    actions.append(deleteButton);
  }
  const cancel = loanButton("Cancel", () => dialog.close());
  actions.append(cancel);
  const submit = el("button", "loan-button loan-primary", "Save analysis");
  submit.type = "submit";
  actions.append(submit);
  form.append(error, actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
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
    if (details.history_locked === "1") detailsToSave.history_locked = "1";
    detailsToSave.principal = String(Number(values.get("property_price")) - Number(values.get("down_payment")));
    const calculation = loanCalculate(detailsToSave);
    if (!calculation) { error.textContent = "Check the price, rate, and term."; return; }
    if (!/^\d+$/.test(detailsToSave.payments_made) || Number(detailsToSave.payments_made) > calculation.schedule.length) {
      error.textContent = "Enter a paid count within the payment schedule."; return;
    }
    busy = true;
    submit.disabled = cancel.disabled = true;
    if (deleteButton) deleteButton.disabled = true;
    const loan = {
      ...(item || {}),
      kind: "loan",
      title,
      date: null,
      priority: item?.priority || "medium",
      notes: item?.notes || "",
      completed: item?.completed || false,
      details: detailsToSave
    };
    try {
      await save(loan);
      dialog.close();
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      busy = false;
      submit.disabled = cancel.disabled = false;
      if (deleteButton) deleteButton.disabled = false;
    }
  });
  if (item) mountItemShowcase(dialog, form, item, { isEditorBusy: () => busy });
  showAppDialog(dialog);
  if (!item) form.elements.title.focus();
}

if (typeof module !== "undefined" && module.exports) module.exports = { loanCalculate, loanPaymentDate, loanItemDetails, loanBaseline, loanItemCalculation, loanInstallmentUpdate, loanHistoryLocked, loanTermsChanged, loanPrepareUpdate, loanChartBreakdown, loanWizardStepsFor, loanWizardValidate, loanWizardPayload };
