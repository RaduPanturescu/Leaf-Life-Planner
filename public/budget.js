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
let budgetChartRange = 12;
let budgetChartView = "flow";
let budgetRecentExpanded = true;
let budgetCategoriesExpanded = false;
let budgetShowTotalNetWorth = false;
const budgetChartSeries = { income: true, expense: true, net: false };

function budgetCents(value) {
  if (typeof value !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents <= 100000000000 ? cents : null;
}

function budgetSignedCents(value) {
  if (typeof value !== "string") return null;
  const negative = value.startsWith("-");
  const cents = budgetCents(negative || value.startsWith("+") ? value.slice(1) : value);
  return cents === null ? null : negative ? -cents : cents;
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

function budgetSmoothPath(points) {
  if (!points.length) return "";
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let index = 1; index < points.length; index++) {
    const [x0, y0] = points[index - 1], [x1, y1] = points[index];
    const mid = (x0 + x1) / 2;
    path += ` C ${mid} ${y0} ${mid} ${y1} ${x1} ${y1}`;
  }
  return path;
}

function budgetNetWorthSeries(items, baseline, start, end) {
  const initial = budgetSignedCents(baseline?.details?.amount);
  if (initial === null || !baseline.date || baseline.date > end || start > end) return [];
  let value = initial;
  const first = baseline.date > start ? baseline.date : start;
  const transactions = budgetTransactions(items)
    .filter((item) => item.date && item.date >= baseline.date && item.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
  const points = [];
  for (const item of transactions) {
    if (item.date >= first) break;
    value += (item.details.direction === "income" ? 1 : -1) * budgetItemCents(item);
  }
  points.push({ date: first, value });
  for (const item of transactions) {
    if (item.date < first) continue;
    value += (item.details.direction === "income" ? 1 : -1) * budgetItemCents(item);
    if (points.length > 1 && points[points.length - 1].date === item.date) points[points.length - 1].value = value;
    else points.push({ date: item.date, value });
  }
  if (points[points.length - 1].date !== end) points.push({ date: end, value });
  return points;
}

function budgetRollDirection(net, oldNet, value, previous) {
  return Math.sign(net - oldNet) || Math.sign(value - previous);
}

function budgetAmount(value, previous, direction) {
  const amount = el("strong", "");
  const formatted = budgetMoney(value);
  if (previous === null || previous === value || reducedMotion.matches) {
    amount.textContent = formatted;
    return amount;
  }
  const readable = el("span", "sr-only", formatted);
  const visual = el("span", "budget-odometer");
  visual.setAttribute("aria-hidden", "true");
  const oldDigits = Array.from(budgetMoney(previous).match(/\d/g) || []).reverse();
  let digitIndex = (formatted.match(/\d/g) || []).length;
  for (const character of formatted) {
    if (!/\d/.test(character)) { visual.append(document.createTextNode(character)); continue; }
    const old = oldDigits[--digitIndex] || "0";
    if (old === character) { visual.append(document.createTextNode(character)); continue; }
    const digit = el("span", "budget-odometer-digit");
    const track = el("span", `budget-odometer-track ${direction > 0 ? "roll-up" : "roll-down"}`);
    const before = el("span", "", old), after = el("span", "", character);
    track.append(...(direction > 0 ? [before, after] : [after, before]));
    digit.append(track); visual.append(digit);
  }
  amount.classList.add(direction > 0 ? "budget-flash-up" : "budget-flash-down");
  amount.append(readable, visual);
  return amount;
}

function budgetButton(label, action, className = "budget-button") {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function budgetPillFrames(from, to) {
  const left = Math.min(from.left, to.left), right = Math.max(from.left + from.width, to.left + to.width);
  return [
    { left: `${from.left}px`, width: `${from.width}px`, offset: 0 },
    { left: `${left}px`, width: `${right - left}px`, offset: .48 },
    { left: `${to.left}px`, width: `${to.width}px`, offset: 1 }
  ];
}

function transitionBudgetControl(container, group, groupSelector, change) {
  const previous = group.querySelector(".is-active");
  const before = previous && typeof previous.getBoundingClientRect === "function" ? previous.getBoundingClientRect() : null;
  const hadFocus = typeof group.contains === "function" && group.contains(document.activeElement);
  change();
  const nextGroup = container.querySelector(groupSelector);
  const next = nextGroup && nextGroup.querySelector(".is-active");
  if (!next) return;
  if (hadFocus && typeof next.focus === "function") next.focus({ preventScroll: true });
  if (reducedMotion.matches || !before || typeof next.getBoundingClientRect !== "function" || typeof nextGroup.getBoundingClientRect !== "function") return;
  const after = next.getBoundingClientRect(), parent = nextGroup.getBoundingClientRect();
  if (!before.width || !after.width || !after.height) return;
  const marker = el("span", "budget-pill-marker");
  if (typeof marker.animate !== "function") return;
  marker.setAttribute("aria-hidden", "true");
  marker.style.top = `${after.top - parent.top}px`;
  marker.style.height = `${after.height}px`;
  nextGroup.classList.add("is-pill-moving");
  nextGroup.append(marker);
  const animation = marker.animate(budgetPillFrames(
    { left: before.left - parent.left, width: before.width },
    { left: after.left - parent.left, width: after.width }
  ), { duration: 360, easing: "cubic-bezier(.2,.7,.2,1)" });
  const finish = () => { marker.remove(); nextGroup.classList.remove("is-pill-moving"); };
  animation.onfinish = finish;
  animation.oncancel = finish;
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
  const previousDashboard = container.querySelector(".budget-dashboard");
  const owner = state.user?.id || state.user?.email || "";
  const sameContext = previousDashboard && previousDashboard.dataset.month === month && previousDashboard.dataset.owner === owner;
  const oldTotals = sameContext ? {
    net: Number(previousDashboard.dataset.net), income: Number(previousDashboard.dataset.income), expense: Number(previousDashboard.dataset.expense)
  } : null;
  const net = budgetNet(totals);
  const baseline = items.find((item) => item.details?.budget_type === "net_worth");
  const today = dateKey(new Date());
  const worthHistory = baseline ? budgetNetWorthSeries(transactions, baseline, baseline.date, today) : [];
  const currentWorth = worthHistory.length ? worthHistory[worthHistory.length - 1].value : null;
  const root = el("div", "budget-dashboard");
  Object.assign(root.dataset, { month, owner, net, income: totals.income, expense: totals.expense });
  const monthNav = el("div", "budget-month-nav");
  const previous = budgetButton("‹", () => { budgetMonth = new Date(budgetMonth.getFullYear(), budgetMonth.getMonth() - 1, 1); renderBudget(); });
  previous.setAttribute("aria-label", "Previous budget month");
  const next = budgetButton("›", () => { budgetMonth = new Date(budgetMonth.getFullYear(), budgetMonth.getMonth() + 1, 1); renderBudget(); });
  next.setAttribute("aria-label", "Next budget month");
  const monthLabel = el("strong", "", budgetMonth.toLocaleDateString("en-GB", { month: "long", year: "numeric" }));
  monthLabel.setAttribute("aria-live", "polite");
  monthNav.append(previous, monthLabel, next); root.append(monthNav);

  const summary = el("div", "budget-summary-grid");
  const netTile = el("button", "budget-summary budget-net budget-net-flip");
  netTile.type = "button";
  const flipper = el("div", "budget-net-flipper");
  const monthlyFace = el("div", "budget-net-face budget-net-front");
  const worthFace = el("div", "budget-net-face budget-net-back");
  const oldNet = oldTotals ? oldTotals.net : null;
  monthlyFace.append(el("span", "", "Net"), budgetAmount(net, oldNet, oldTotals ? budgetRollDirection(net, oldNet, net, oldNet) : 0), el("small", "", month === today.slice(0, 7) ? "This month" : monthLabel.textContent));
  const worthText = currentWorth === null ? (baseline ? "Not available yet" : "Not set") : budgetMoney(currentWorth);
  worthFace.append(el("span", "", "Total net worth"), el("strong", "", worthText),
    el("small", "", currentWorth !== null ? "As of today"
      : baseline && baseline.date > today ? `Starts ${baseline.date}` : "Set a starting value in Net worth"));
  flipper.append(monthlyFace, worthFace);
  netTile.append(flipper);
  function updateNetTile() {
    flipper.classList.toggle("is-flipped", budgetShowTotalNetWorth);
    monthlyFace.setAttribute("aria-hidden", String(budgetShowTotalNetWorth));
    worthFace.setAttribute("aria-hidden", String(!budgetShowTotalNetWorth));
    netTile.setAttribute("aria-pressed", String(budgetShowTotalNetWorth));
    netTile.setAttribute("aria-label", budgetShowTotalNetWorth
      ? `Total net worth ${worthText}. Show monthly net.`
      : `Monthly net ${budgetMoney(net)}. Show total net worth.`);
  }
  netTile.addEventListener("click", () => { budgetShowTotalNetWorth = !budgetShowTotalNetWorth; updateNetTile(); });
  updateNetTile();
  summary.append(netTile);
  [["Income", totals.income, "budget-income", "income"], ["Spending", totals.expense, "budget-spend", "expense"]].forEach(([label, amount, style, key]) => {
    const tile = el("div", `budget-summary ${style}`);
    const before = oldTotals ? oldTotals[key] : null;
    const direction = oldTotals ? budgetRollDirection(net, oldTotals.net, amount, before) : 0;
    tile.append(el("span", "", label), budgetAmount(amount, before, direction), el("small", "", "Selected month"));
    summary.append(tile);
  });
  root.append(summary);

  const grid = el("div", "budget-grid");
  const chart = { panel: el("section", "budget-panel budget-flow-panel"), head: el("div", "budget-panel-head") };
  chart.panel.append(chart.head);
  const chartSwitch = el("div", "budget-chart-switch");
  chartSwitch.setAttribute("role", "group");
  chartSwitch.setAttribute("aria-label", "Budget chart view");
  [["flow", "Monthly flow"], ["worth", "Net worth"]].forEach(([view, label]) => {
    const button = budgetButton(label, () => {
      if (budgetChartView === view) return;
      transitionBudgetControl(container, chartSwitch, ".budget-chart-switch", () => { budgetChartView = view; renderBudget(); });
    },
      `budget-chart-switch-button${budgetChartView === view ? " is-active" : ""}`);
    button.setAttribute("aria-pressed", String(budgetChartView === view));
    chartSwitch.append(button);
  });
  chart.head.append(chartSwitch);
  const rangeControls = el("div", "budget-range-controls");
  rangeControls.setAttribute("role", "group");
  rangeControls.setAttribute("aria-label", `${budgetChartView === "flow" ? "Monthly flow" : "Net worth"} time range`);
  [3, 6, 12].forEach((range) => {
    const button = budgetButton(String(range), () => {
      if (budgetChartRange === range) return;
      transitionBudgetControl(container, rangeControls, ".budget-range-controls", () => { budgetChartRange = range; renderBudget(); });
    }, `budget-range-button${range === budgetChartRange ? " is-active" : ""}`);
    button.setAttribute("aria-label", `Show ${range} months`);
    button.setAttribute("aria-pressed", String(range === budgetChartRange));
    rangeControls.append(button);
  });
  if (budgetChartView === "flow") chart.head.append(rangeControls);
  const chartBody = el("div", "budget-chart-body");
  const flowPane = el("div", `budget-chart-pane budget-flow-pane${budgetChartView === "flow" ? "" : " is-inactive"}`);
  const worthPane = el("div", `budget-chart-pane${budgetChartView === "worth" ? "" : " is-inactive"}`);
  flowPane.setAttribute("aria-hidden", String(budgetChartView !== "flow"));
  worthPane.setAttribute("aria-hidden", String(budgetChartView !== "worth"));
  flowPane.inert = budgetChartView !== "flow";
  worthPane.inert = budgetChartView !== "worth";
  chartBody.append(flowPane, worthPane);
  chart.panel.append(chartBody);
  renderBudgetNetWorth({ panel: worthPane }, transactions, baseline, budgetMonth, null, budgetChartView === "worth");
  const chartViewport = el("div", "budget-chart-viewport");
  const bars = el("div", "budget-chart");
  bars.dataset.range = String(budgetChartRange);
  bars.setAttribute("role", "list");
  bars.setAttribute("aria-label", `Monthly income, spending, and net cash flow over ${budgetChartRange} months`);
  bars.style.gridTemplateColumns = `repeat(${budgetChartRange}, minmax(0, 1fr))`;
  const months = Array.from({ length: budgetChartRange }, (_, index) => new Date(budgetMonth.getFullYear(), budgetMonth.getMonth() - budgetChartRange + index + 1, 1));
  const monthly = months.map((date) => budgetTotals(items, budgetMonthKey(date)));
  const max = Math.max(1, ...monthly.flatMap((entry) => [entry.income, entry.expense, Math.abs(budgetNet(entry))]));
  months.forEach((date, index) => {
    const column = el("div", "budget-chart-column");
    const pair = el("div", "budget-bars");
    [["income", monthly[index].income], ["expense", monthly[index].expense]].forEach(([key, amount]) => {
      const bar = el("div", `budget-bar budget-bar-${key}`);
      bar.style.height = `${amount / max * 50}%`;
      if (key === "expense") bar.style.top = "50%";
      else bar.style.bottom = "50%";
      bar.hidden = !budgetChartSeries[key];
      bar.setAttribute("aria-hidden", "true");
      pair.append(bar);
    });
    const label = date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    column.setAttribute("role", "listitem");
    column.setAttribute("aria-label", `${label}: income ${budgetMoney(monthly[index].income)}, spending ${budgetMoney(monthly[index].expense)}, net ${budgetMoney(budgetNet(monthly[index]))}`);
    const monthText = el("small", "");
    monthText.append(
      el("span", "budget-month-short", date.toLocaleDateString("en-US", { month: "short" })),
      el("span", "budget-month-full", date.toLocaleDateString("en-US", { month: "short", ...(budgetChartRange === 12 ? { year: "2-digit" } : {}) }))
    );
    column.append(pair, monthText);
    bars.append(column);
  });
  const netLine = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  netLine.setAttribute("class", `budget-net-line${budgetChartSeries.net ? "" : " is-hidden"}`);
  netLine.setAttribute("viewBox", "0 0 1000 160");
  netLine.setAttribute("preserveAspectRatio", "none");
  netLine.setAttribute("aria-hidden", "true");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
  line.setAttribute("d", budgetSmoothPath(monthly.map((entry, index) =>
    [(index + 0.5) * 1000 / monthly.length, 80 - budgetNet(entry) / max * 80])));
  netLine.append(line);
  bars.append(netLine);
  const currentNet = budgetNet(monthly[monthly.length - 1]);
  const netIndicator = el("span", "budget-axis-indicator", budgetAxisMoney(currentNet));
  netIndicator.style.top = `${50 - currentNet / max * 50}%`;
  netIndicator.hidden = !budgetChartSeries.net;
  const netOverlapTicks = [];
  const legend = el("div", "budget-legend");
  [["income", "budget-legend-income", "Income"], ["expense", "budget-legend-spend", "Spending"], ["net", "budget-legend-net", "Net"]].forEach(([key, className, label]) => {
    const toggle = el("button", `budget-legend-toggle ${className}`, label);
    toggle.type = "button";
    toggle.classList.toggle("is-hidden", !budgetChartSeries[key]);
    toggle.setAttribute("aria-pressed", String(budgetChartSeries[key]));
    toggle.setAttribute("aria-label", `${budgetChartSeries[key] ? "Hide" : "Show"} ${label.toLowerCase()} series`);
    toggle.addEventListener("click", () => {
      budgetChartSeries[key] = !budgetChartSeries[key];
      if (key === "net") {
        netLine.classList.toggle("is-hidden", !budgetChartSeries[key]);
        netIndicator.hidden = !budgetChartSeries[key];
        netOverlapTicks.forEach((tick) => { tick.hidden = budgetChartSeries.net; });
      }
      else bars.querySelectorAll(`.budget-bar-${key}`).forEach((bar) => {
        bar.hidden = !budgetChartSeries[key];
      });
      toggle.setAttribute("aria-pressed", String(budgetChartSeries[key]));
      toggle.classList.toggle("is-hidden", !budgetChartSeries[key]);
      toggle.setAttribute("aria-label", `${budgetChartSeries[key] ? "Hide" : "Show"} ${label.toLowerCase()} series`);
    });
    legend.append(toggle);
  });
  chartViewport.append(bars);
  const plotLayout = el("div", "budget-plot-layout");
  const axis = el("div", "budget-flow-axis");
  axis.setAttribute("aria-hidden", "true");
  [max, 0, -max].forEach((value) => {
    const tick = el("span", "budget-axis-tick", budgetAxisMoney(value));
    const y = 50 - value / max * 50;
    tick.style.top = `${y}%`;
    axis.append(tick);
    if (Math.abs(y - (50 - currentNet / max * 50)) * 2.6 < 16) {
      tick.hidden = budgetChartSeries.net;
      netOverlapTicks.push(tick);
    }
  });
  axis.append(netIndicator);
  plotLayout.append(chartViewport, axis);
  flowPane.append(plotLayout, legend);
  grid.append(chart.panel);

  const cardPanel = budgetPanel("Credit cards");
  cardPanel.panel.append(BudgetCards.create({
    cards, header: cardPanel.head, initialIndex: budgetCardIndex,
    onChange: (index) => { budgetCardIndex = index; },
    onEdit: (card) => openBudgetCard(card),
    formatMoney: (value) => budgetMoney(budgetCents(value) ?? 0)
  }));
  grid.append(cardPanel.panel);

  const recent = budgetPanel("Recent transactions", monthLabel.textContent);
  recent.panel.classList.add("budget-recent-panel");
  const recentContent = el("div", "budget-recent-content");
  const recentRows = [];
  const recentScope = `budget:recent:${month}`;
  recentContent.id = "budget-recent-content";
  recentContent.hidden = !budgetRecentExpanded;
  const recentToggle = budgetButton(budgetRecentExpanded ? "Hide" : "Show", () => {
    budgetRecentExpanded = !budgetRecentExpanded;
    recentContent.hidden = !budgetRecentExpanded;
    recentToggle.textContent = budgetRecentExpanded ? "Hide" : "Show";
    recentToggle.setAttribute("aria-expanded", String(budgetRecentExpanded));
    recentToggle.setAttribute("aria-label", `${budgetRecentExpanded ? "Hide" : "Show"} recent transactions`);
    if (budgetRecentExpanded && typeof animateFeedRows === "function") animateFeedRows(recentScope, recentRows);
    else if (!budgetRecentExpanded && typeof resetFeedMotion === "function") resetFeedMotion(recentScope);
  });
  recentToggle.setAttribute("aria-controls", recentContent.id);
  recentToggle.setAttribute("aria-expanded", String(budgetRecentExpanded));
  recentToggle.setAttribute("aria-label", `${budgetRecentExpanded ? "Hide" : "Show"} recent transactions`);
  recent.head.append(recentToggle);
  const current = transactions.filter((item) => item.date?.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date) || String(b.created_at || "").localeCompare(String(a.created_at || "")));
  if (!current.length) recentContent.append(el("p", "budget-empty", "No transactions for this month."));
  current.forEach((item, index) => {
    const row = el("div", "budget-transaction");
    const description = el("div", "");
    description.append(el("strong", "", item.title), el("small", "budget-muted", `${item.date} · ${budgetCategories[item.details.category] || "Other"}`));
    const amount = el("strong", item.details.direction === "income" ? "budget-positive" : "", `${item.details.direction === "income" ? "+" : "−"}${budgetMoney(budgetItemCents(item))}`);
    row.append(description, amount, budgetButton("Edit", () => item.details.budget_type === "transaction" ? openBudgetTransaction(item) : openItem(item), "budget-link"));
    recentContent.append(row);
    recentRows.push([row, item.id ?? index]);
  });
  recent.panel.append(recentContent);
  grid.append(recent.panel);

  const categories = budgetPanel("Spending categories");
  const breakdown = Object.entries(totals.categories).sort((a, b) => b[1] - a[1]);
  const categoryRows = [];
  const extraCategoryRows = [];
  if (!breakdown.length) categories.panel.append(el("p", "budget-empty", "No spending to categorise yet."));
  breakdown.forEach(([category, amount], index) => {
    const row = el("div", "budget-category");
    const line = el("div", "budget-category-line");
    line.append(el("strong", "", budgetCategories[category]), el("span", "", budgetMoney(amount)));
    const track = el("div", "budget-progress");
    const fill = el("div", "budget-progress-fill");
    fill.style.width = `${amount / totals.expense * 100}%`;
    track.append(fill); row.append(line, track); categories.panel.append(row);
    if (index >= 3) {
      row.hidden = !budgetCategoriesExpanded;
      extraCategoryRows.push([row, category]);
    } else categoryRows.push([row, category]);
  });
  if (breakdown.length > 3) {
    const categoryToggle = budgetButton(budgetCategoriesExpanded ? "Show less" : "Show all", () => {
      budgetCategoriesExpanded = !budgetCategoriesExpanded;
      extraCategoryRows.forEach(([row]) => { row.hidden = !budgetCategoriesExpanded; });
      categoryToggle.textContent = budgetCategoriesExpanded ? "Show less" : "Show all";
      categoryToggle.setAttribute("aria-expanded", String(budgetCategoriesExpanded));
      if (budgetCategoriesExpanded && typeof animateFeedRows === "function") {
        animateFeedRows(`budget:categories-extra:${month}`, extraCategoryRows);
      } else if (!budgetCategoriesExpanded && typeof resetFeedMotion === "function") {
        resetFeedMotion(`budget:categories-extra:${month}`);
      }
    }, "budget-button budget-category-toggle");
    categoryToggle.setAttribute("aria-expanded", String(budgetCategoriesExpanded));
    categories.panel.append(categoryToggle);
  }
  grid.append(categories.panel); root.append(grid);
  const unclassified = items.filter((item) => !cards.includes(item) && !transactions.includes(item) && item.details?.budget_type !== "net_worth");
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
  if (typeof animateFeedRows === "function") {
    animateFeedRows(recentScope, recentRows);
    animateFeedRows(`budget:categories:${month}`, categoryRows);
    if (budgetCategoriesExpanded) animateFeedRows(`budget:categories-extra:${month}`, extraCategoryRows);
  }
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
  input(type === "card" ? "Card nickname" : "Transaction name", "title", "text", item?.title);
  if (type === "transaction") {
    select("Type", "direction", [["expense", "Expense"], ["income", "Income"]], details.direction || "expense");
    input("Amount (€)", "amount", "number", details.amount, { min: "0.01" });
    select("Category", "category", Object.entries(budgetCategories), details.category || "other");
    input("Date", "date", "date", item?.date || date || dateKey(new Date()));
  } else {
    BudgetCards.appendEditorFields(fields, details, Boolean(item));
    input("Outstanding debt (€)", "debt", "number", details.debt ?? "0");
    input("Credit limit (€)", "limit", "number", details.limit, { min: "0.01" });
  }
  form.append(fields);
  const error = el("p", "budget-error"); error.setAttribute("role", "alert"); form.append(error);
  const actions = el("div", "budget-dialog-actions");
  if (item) actions.append(holdButton("delete", async () => {
    fieldset.disabled = true;
    try { await remove(item); dialog.close(); } catch (failure) { error.textContent = failure.message; fieldset.disabled = false; }
  }, `Delete "${item.title}"? This cannot be undone.`, "budget-delete"));
  actions.append(budgetButton("Cancel", () => dialog.close()));
  const submit = el("button", "budget-button budget-primary", "Save"); submit.type = "submit"; actions.append(submit);
  const fieldset = document.createElement("fieldset");
  fieldset.className = "budget-editor-fieldset";
  fields.replaceWith(fieldset); fieldset.append(fields, actions); form.append(error, fieldset);
  dialog.append(form); document.body.append(dialog);
  dialog.addEventListener("cancel", (event) => { if (fieldset.disabled) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const name = values.get("title").trim();
    if (!name || new TextEncoder().encode(name).length > 200) { error.textContent = "Enter a name of at most 200 bytes."; return; }
    if (type === "card" && !BudgetCards.validateName(name)) { error.textContent = "Use a nickname, not a card number or security code."; return; }
    const moneyFields = type === "card" ? ["debt", "limit"] : ["amount"];
    if (moneyFields.some((key) => budgetCents(values.get(key)) === null || (key !== "debt" && budgetCents(values.get(key)) === 0))) {
      error.textContent = "Enter valid amounts with at most two decimal places."; return;
    }
    let cardFields;
    if (type === "card") {
      try { cardFields = BudgetCards.readEditorFields(values); }
      catch (failure) { error.textContent = failure.message; return; }
    }
    const details = type === "card"
      ? { budget_type: type, debt: values.get("debt"), limit: values.get("limit"), ...cardFields }
      : { budget_type: type, amount: values.get("amount"), direction: values.get("direction"), category: values.get("category") };
    const payload = { ...(item || {}), kind: "budget", title: name, date: type === "card" ? null : values.get("date"), priority: item?.priority || "medium", notes: "", completed: false, details };
    fieldset.disabled = true; error.textContent = "";
    try { await save(payload); dialog.close(); } catch (failure) { error.textContent = failure.message; fieldset.disabled = false; }
  });
  if (item) mountItemShowcase(dialog, form, item, { isEditorBusy: () => fieldset.disabled });
  showAppDialog(dialog);
}

if (typeof module !== "undefined" && module.exports) module.exports = { budgetCents, budgetSignedCents, budgetItemCents, budgetMonthKey, budgetTransactions, budgetTotals, budgetNet, budgetSmoothPath, budgetPillFrames, budgetNetWorthSeries, budgetRollDirection };
