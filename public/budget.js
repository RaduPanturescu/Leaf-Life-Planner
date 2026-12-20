"use strict";

const budgetCategories = {
  food: "Food & dining", housing: "Housing", transport: "Transport",
  shopping: "Shopping", health: "Health", leisure: "Leisure",
  bills: "Bills", income: "Income", other: "Other"
};
const budgetCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
let budgetMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let budgetCardIndex = 0;
let budgetChartRange = 6;

function budgetCents(value) {
  if (typeof value !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents <= 100000000000 ? cents : null;
}

function budgetMonthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function budgetItemCents(item) {
  const amount = item.details?.amount;
  const strict = budgetCents(amount);
  if (strict !== null || item.details?.budget_type) return strict;
  if (typeof amount !== "string" || !amount.trim()) return null;
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0 || value > 1000000000000) return null;
  return Math.round(value * 100);
}

function budgetTransactions(items) {
  return items.filter((item) => item.kind === "budget" && item.details?.budget_type !== "card"
    && (item.details?.budget_type === "transaction" || !("budget_type" in (item.details || {})))
    && ["income", "expense"].includes(item.details?.direction)
    && budgetItemCents(item) !== null);
}

function budgetTotals(items, month) {
  const result = { income: 0, expense: 0, categories: {} };
  budgetTransactions(items).filter((item) => item.date && item.date.slice(0, 7) === month).forEach((item) => {
    const cents = budgetItemCents(item);
    result[item.details.direction] += cents;
    if (item.details.direction === "expense") {
      const category = Object.hasOwn(budgetCategories, item.details.category) ? item.details.category : "other";
      result.categories[category] = (result.categories[category] || 0) + cents;
    }
  });
  return result;
}

function budgetNet(totals) { return totals.income - totals.expense; }

function budgetMoney(cents) { return budgetCurrency.format(cents / 100); }

function budgetButton(label, action, className = "budget-button") {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function budgetPanel(title, subtitle) {
  const panel = el("section", "budget-panel");
  const head = el("div", "budget-panel-head");
  const heading = el("div", "");
  heading.append(el("h3", "", title));
  if (subtitle) heading.append(el("p", "budget-muted", subtitle));
  head.append(heading); panel.append(head);
  return { panel, head };
}

function renderBudget() {
  const container = document.querySelector("#list-items");
  if (!container) return;
  const items = state.items.filter((item) => item.kind === "budget");
  const transactions = budgetTransactions(items);
  const cards = items.filter((item) => item.details?.budget_type === "card");
  const month = budgetMonthKey(budgetMonth);
  const totals = budgetTotals(items, month);
  const root = el("div", "budget-dashboard");
  const intro = el("div", "budget-intro");
  const introText = el("div", "");
  introText.append(el("p", "budget-kicker", "A personal overview of what comes in and goes out."), el("h2", "", "A clearer picture."));
  const actions = el("div", "budget-actions");
  actions.append(budgetButton("+ Add transaction", () => openBudgetTransaction(), "budget-button budget-primary"), budgetButton("+ Add card", () => openBudgetCard()));
  intro.append(introText, actions); root.append(intro);

  const monthNav = el("div", "budget-month-nav");
  const previous = budgetButton("‹", () => { budgetMonth = new Date(budgetMonth.getFullYear(), budgetMonth.getMonth() - 1, 1); renderBudget(); });
  previous.setAttribute("aria-label", "Previous budget month");
  const next = budgetButton("›", () => { budgetMonth = new Date(budgetMonth.getFullYear(), budgetMonth.getMonth() + 1, 1); renderBudget(); });
  next.setAttribute("aria-label", "Next budget month");
  const monthLabel = el("strong", "", budgetMonth.toLocaleDateString("en-GB", { month: "long", year: "numeric" }));
  monthLabel.setAttribute("aria-live", "polite");
  monthNav.append(previous, monthLabel, next); root.append(monthNav);

  const summary = el("div", "budget-summary-grid");
  [["Net", budgetNet(totals), "budget-net"], ["Income", totals.income, "budget-income"], ["Spending", totals.expense, "budget-spend"]].forEach(([label, amount, style]) => {
    const tile = el("div", `budget-summary ${style}`);
    tile.append(el("span", "", label), el("strong", "", budgetMoney(amount)), el("small", "", "Selected month"));
    summary.append(tile);
  });
  root.append(summary);

  const grid = el("div", "budget-grid");
  const chart = budgetPanel("Monthly flow", `Income, spending, and net cash flow over ${budgetChartRange} months`);
  const rangeControls = el("div", "budget-range-controls");
  rangeControls.setAttribute("role", "group");
  rangeControls.setAttribute("aria-label", "Monthly flow time range");
  [3, 6, 12].forEach((range) => {
    const button = budgetButton(String(range), () => {
      budgetChartRange = range;
      renderBudget();
    }, `budget-range-button${range === budgetChartRange ? " is-active" : ""}`);
    button.setAttribute("aria-label", `Show ${range} months`);
    button.setAttribute("aria-pressed", String(range === budgetChartRange));
    rangeControls.append(button);
  });
  chart.head.append(rangeControls);
  const bars = el("div", "budget-chart");
  bars.setAttribute("role", "list");
  bars.setAttribute("aria-label", `Monthly income, spending, and net cash flow over ${budgetChartRange} months`);
  bars.style.gridTemplateColumns = `repeat(${budgetChartRange}, minmax(0, 1fr))`;
  const months = Array.from({ length: budgetChartRange }, (_, index) => new Date(budgetMonth.getFullYear(), budgetMonth.getMonth() - budgetChartRange + index + 1, 1));
  const monthly = months.map((date) => budgetTotals(items, budgetMonthKey(date)));
  const max = Math.max(1, ...monthly.flatMap((entry) => [entry.income, entry.expense, Math.abs(budgetNet(entry))]));
  months.forEach((date, index) => {
    const column = el("div", "budget-chart-column");
    const pair = el("div", "budget-bars");
    [["income", "Income", monthly[index].income], ["expense", "Spending", monthly[index].expense], ["net", "Net", budgetNet(monthly[index])]].forEach(([key, label, amount]) => {
      const bar = el("div", `budget-bar budget-bar-${key}`);
      bar.style.height = `${Math.abs(amount) / max * 50}%`;
      if (key === "net" && amount < 0) bar.style.top = "50%";
      else bar.style.bottom = "50%";
      bar.setAttribute("aria-hidden", "true");
      pair.append(bar);
    });
    const label = date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    column.setAttribute("role", "listitem");
    column.setAttribute("aria-label", `${label}: income ${budgetMoney(monthly[index].income)}, spending ${budgetMoney(monthly[index].expense)}, net ${budgetMoney(budgetNet(monthly[index]))}`);
    column.append(pair, el("small", "", date.toLocaleDateString("en-GB", { month: "short", ...(budgetChartRange === 12 ? { year: "2-digit" } : {}) })));
    bars.append(column);
  });
  const legend = el("div", "budget-legend");
  const legendSeries = { income: true, expense: true, net: true };
  [["income", "budget-legend-income", "Income"], ["expense", "budget-legend-spend", "Spending"], ["net", "budget-legend-net", "Net"]].forEach(([key, className, label]) => {
    const toggle = el("button", `budget-legend-toggle ${className}`, label);
    toggle.type = "button";
    toggle.setAttribute("aria-pressed", "true");
    toggle.setAttribute("aria-label", `Hide ${label.toLowerCase()} series`);
    toggle.addEventListener("click", () => {
      legendSeries[key] = !legendSeries[key];
      bars.querySelectorAll(`.budget-bar-${key}`).forEach((bar) => {
        bar.hidden = !legendSeries[key];
      });
      toggle.setAttribute("aria-pressed", String(legendSeries[key]));
      toggle.classList.toggle("is-hidden", !legendSeries[key]);
      toggle.setAttribute("aria-label", `${legendSeries[key] ? "Hide" : "Show"} ${label.toLowerCase()} series`);
    });
    legend.append(toggle);
  });
  chart.panel.append(bars, legend); grid.append(chart.panel);

  const cardPanel = budgetPanel("Credit cards", "Manually tracked · no bank connection");
  if (cards.length) {
    budgetCardIndex = ((budgetCardIndex % cards.length) + cards.length) % cards.length;
    const card = cards[budgetCardIndex], debt = budgetCents(card.details.debt) ?? 0, limit = budgetCents(card.details.limit) ?? 0;
    const visual = el("div", "budget-credit-card");
    visual.append(el("span", "budget-card-label", "CREDIT CARD · MANUAL"), el("strong", "budget-card-name", card.title), el("span", "", "Outstanding debt"), el("b", "budget-card-debt", budgetMoney(debt)), el("small", "", `Limit ${budgetMoney(limit)} · Available ${budgetMoney(Math.max(0, limit - debt))}`));
    let touchX = null;
    visual.addEventListener("touchstart", (event) => { touchX = event.changedTouches[0].clientX; }, { passive: true });
    visual.addEventListener("touchend", (event) => {
      if (touchX !== null && Math.abs(event.changedTouches[0].clientX - touchX) > 40 && cards.length > 1) {
        budgetCardIndex += event.changedTouches[0].clientX < touchX ? 1 : -1; renderBudget();
      }
      touchX = null;
    }, { passive: true });
    const cardActions = el("div", "budget-card-actions");
    const prev = budgetButton("←", () => { budgetCardIndex--; renderBudget(); });
    prev.setAttribute("aria-label", "Previous credit card"); prev.disabled = cards.length < 2;
    const nextCard = budgetButton("→", () => { budgetCardIndex++; renderBudget(); });
    nextCard.setAttribute("aria-label", "Next credit card"); nextCard.disabled = cards.length < 2;
    const shuffle = budgetButton("Shuffle", () => {
      budgetCardIndex = (budgetCardIndex + 1 + Math.floor(Math.random() * (cards.length - 1))) % cards.length;
      renderBudget();
    });
    shuffle.disabled = cards.length < 2;
    cardActions.append(prev, el("span", "", `${budgetCardIndex + 1} / ${cards.length}`), nextCard, shuffle, budgetButton("Edit", () => openBudgetCard(card)));
    cardPanel.panel.append(visual, cardActions);
  } else cardPanel.panel.append(el("p", "budget-empty", "No cards yet. Add a card to track its debt and limit."));
  grid.append(cardPanel.panel);

  const recent = budgetPanel("Recent transactions", "For the selected month");
  const current = transactions.filter((item) => item.date?.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at || "").localeCompare(String(a.created_at || "")));
  if (!current.length) recent.panel.append(el("p", "budget-empty", "No transactions for this month."));
  current.forEach((item) => {
    const row = el("div", "budget-transaction");
    const description = el("div", "");
    description.append(el("strong", "", item.title), el("small", "budget-muted", `${item.date} · ${budgetCategories[item.details.category] || "Other"}`));
    const amount = el("strong", item.details.direction === "income" ? "budget-positive" : "", `${item.details.direction === "income" ? "+" : "−"}${budgetMoney(budgetItemCents(item))}`);
    row.append(description, amount, budgetButton("Edit", () => item.details.budget_type === "transaction" ? openBudgetTransaction(item) : openItem(item), "budget-link"));
    recent.panel.append(row);
  });
  grid.append(recent.panel);

  const categories = budgetPanel("Spending categories", "Where your money went this month");
  const breakdown = Object.entries(totals.categories).sort((a, b) => b[1] - a[1]);
  if (!breakdown.length) categories.panel.append(el("p", "budget-empty", "No spending to categorise yet."));
  breakdown.forEach(([category, amount]) => {
    const row = el("div", "budget-category");
    const line = el("div", "budget-category-line");
    line.append(el("strong", "", budgetCategories[category]), el("span", "", budgetMoney(amount)));
    const track = el("div", "budget-progress");
    const fill = el("div", "budget-progress-fill");
    fill.style.width = `${amount / totals.expense * 100}%`;
    track.append(fill); row.append(line, track); categories.panel.append(row);
  });
  grid.append(categories.panel); root.append(grid);
  const unclassified = items.filter((item) => !cards.includes(item) && !transactions.includes(item));
  const undated = transactions.filter((item) => !item.date);
  if (unclassified.length || undated.length) {
    const legacy = budgetPanel("Other budget entries", "Older or undated entries are not included in monthly totals.");
    [...undated, ...unclassified].forEach((item) => {
      const row = el("div", "budget-transaction");
      row.append(el("strong", "", item.title), budgetButton("Edit", () => openItem(item), "budget-link"));
      legacy.panel.append(row);
    });
    root.append(legacy.panel);
  }
  container.replaceChildren(root);
  const count = document.querySelector("#list-count");
  if (count) count.textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
}

function openBudgetTransaction(item = null, date = null) { budgetEditor("transaction", item, date); }
function openBudgetCard(item = null) { budgetEditor("card", item); }

function budgetEditor(type, item, date = null) {
  if (document.querySelector(".budget-dialog[open]")) return;
  const dialog = el("dialog", "budget-dialog");
  const form = document.createElement("form");
  const title = el("h2", "", `${item ? "Edit" : "Add"} ${type === "card" ? "credit card" : "transaction"}`);
  title.id = "budget-dialog-title"; dialog.setAttribute("aria-labelledby", title.id);
  form.append(title);
  if (type === "card") form.append(el("p", "budget-muted", "Manual tracking only. Never enter card numbers or security codes."));
  const fields = el("div", "budget-form-grid");
  function input(labelText, name, inputType, value, options = {}) {
    const label = el("label", "", labelText);
    const control = document.createElement("input");
    control.type = inputType; control.name = name; control.value = value ?? "";
    control.required = true;
    if (inputType === "text") control.maxLength = 200;
    if (inputType === "number") { control.min = options.min || "0"; control.max = "1000000000"; control.step = "0.01"; }
    label.append(control); fields.append(label); return control;
  }
  function select(labelText, name, options, value) {
    const label = el("label", "", labelText);
    const control = document.createElement("select"); control.name = name;
    options.forEach(([key, text]) => { const option = el("option", "", text); option.value = key; control.append(option); });
    control.value = value; label.append(control); fields.append(label);
  }
  const details = item?.details || {};
  input(type === "card" ? "Card nickname" : "Description", "title", "text", item?.title);
  if (type === "transaction") {
    select("Type", "direction", [["expense", "Expense"], ["income", "Income"]], details.direction || "expense");
    input("Amount (€)", "amount", "number", details.amount, { min: "0.01" });
    select("Category", "category", Object.entries(budgetCategories), details.category || "other");
    input("Date", "date", "date", item?.date || date || dateKey(new Date()));
  } else {
    input("Outstanding debt (€)", "debt", "number", details.debt ?? "0");
    input("Credit limit (€)", "limit", "number", details.limit, { min: "0.01" });
  }
  form.append(fields);
  const error = el("p", "budget-error"); error.setAttribute("role", "alert"); form.append(error);
  const actions = el("div", "budget-dialog-actions");
  if (item) actions.append(budgetButton("Delete", async () => {
    if (!confirm(`Delete "${item.title}"?`)) return;
    fieldset.disabled = true;
    try { await remove(item); dialog.close(); } catch (failure) { error.textContent = failure.message; fieldset.disabled = false; }
  }, "budget-button budget-delete"));
  actions.append(budgetButton("Cancel", () => dialog.close()));
  const submit = el("button", "budget-button budget-primary", "Save"); submit.type = "submit"; actions.append(submit);
  const fieldset = document.createElement("fieldset");
  fieldset.className = "budget-editor-fieldset";
  fields.replaceWith(fieldset); fieldset.append(fields, actions); form.append(error, fieldset);
  dialog.append(form); document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const name = values.get("title").trim();
    if (!name || new TextEncoder().encode(name).length > 200) { error.textContent = "Enter a name of at most 200 bytes."; return; }
    const moneyFields = type === "card" ? ["debt", "limit"] : ["amount"];
    if (moneyFields.some((key) => budgetCents(values.get(key)) === null || (key !== "debt" && budgetCents(values.get(key)) === 0))) {
      error.textContent = "Enter valid amounts with at most two decimal places."; return;
    }
    const details = type === "card"
      ? { budget_type: type, debt: values.get("debt"), limit: values.get("limit") }
      : { budget_type: type, amount: values.get("amount"), direction: values.get("direction"), category: values.get("category") };
    const payload = { ...(item || {}), kind: "budget", title: name, date: type === "card" ? null : values.get("date"), priority: item?.priority || "medium", notes: "", completed: false, details };
    fieldset.disabled = true; error.textContent = "";
    try { await save(payload); dialog.close(); } catch (failure) { error.textContent = failure.message; fieldset.disabled = false; }
  });
  dialog.showModal();
}

if (typeof module !== "undefined" && module.exports) module.exports = { budgetCents, budgetItemCents, budgetMonthKey, budgetTransactions, budgetTotals, budgetNet };
