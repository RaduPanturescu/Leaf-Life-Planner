"use strict";

const budgetAxisCurrency = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 2
});

function budgetAxisMoney(cents) {
  return budgetAxisCurrency.format(cents / 100);
}

let budgetWorthSelection = null;

function renderBudgetNetWorth(chart, transactions, baseline, month, range, active = true) {
  if (!baseline) {
    const setup = el("div", "budget-worth-setup");
    setup.append(budgetButton("Set starting value", () => openBudgetNetWorthEditor(null, month)));
    chart.panel.append(setup, el("p", "budget-empty", "Set a starting value and date to see your net worth over time."));
    return;
  }

  const firstMonth = range === null
    ? new Date(`${baseline.date.slice(0, 7)}-01T12:00:00`)
    : new Date(month.getFullYear(), month.getMonth() - range + 1, 1);
  const start = dateKey(firstMonth);
  const monthEnd = dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const today = dateKey(new Date());
  const end = monthEnd < today ? monthEnd : today;
  const series = budgetNetWorthSeries(transactions, baseline, start, end);
  const startsWithBalance = series.length > 1 && series[0].date === baseline.date && series[1].date === baseline.date;
  const points = [];
  series.forEach((point, index) => {
    if (points.length && points[points.length - 1].date === point.date && !(startsWithBalance && index === 1)) points[points.length - 1] = point;
    else points.push(point);
  });
  const summary = el("div", "budget-worth-summary");
  const amount = points.length ? points[points.length - 1].value : budgetSignedCents(baseline.details.amount);
  const value = budgetButton(budgetMoney(amount), () => openBudgetNetWorthEditor(baseline, month), "budget-worth-value");
  value.title = "Edit starting net worth";
  const dateLabel = el("span", "sr-only", points.length ? "" : `Starting value on ${baseline.date}`);
  summary.append(value, dateLabel);
  chart.panel.append(summary);
  if (!points.length) {
    value.setAttribute("aria-label", `Edit starting net worth; displayed value ${budgetMoney(amount)}`);
    chart.panel.append(el("p", "budget-empty", start > end
      ? "No net worth history is available after today."
      : "No net worth data in this period. Choose another month or edit your starting date."));
    return;
  }

  const firstTime = Date.parse(`${points[0].date}T00:00:00Z`);
  const lastTime = Date.parse(`${points[points.length - 1].date}T00:00:00Z`);
  const times = points.map((point) => Date.parse(`${point.date}T00:00:00Z`));
  const values = points.map((point) => point.value);
  const minimum = Math.min(...values), maximum = Math.max(...values);
  const magnitude = Math.abs(amount);
  const baseStep = magnitude < 100000 ? 10000 : magnitude < 1000000 ? 25000 : 100000;
  const distance = Math.max(amount - minimum, maximum - amount);
  const step = baseStep * Math.max(1, Math.ceil(distance / (3 * baseStep)));
  const low = amount - 3 * step, high = amount + 3 * step;
  const height = 260;
  const yFor = (value) => height - 10 - (value - low) / (high - low) * (height - 20);
  const coords = points.map((point, index) => ({
    x: lastTime === firstTime ? 500 : 6 + (times[index] - firstTime) / (lastTime - firstTime) * 988,
    y: yFor(point.value)
  }));
  if (startsWithBalance && coords.length > 1) {
    if (lastTime === firstTime) { coords[0].x = 480; coords[1].x = 520; }
    else coords[1].x = Math.min(coords[2]?.x ?? 994, coords[0].x + 8);
  }

  const viewport = el("div", "budget-worth-viewport");
  const plot = el("div", "budget-worth-chart");
  const monthCount = range === null
    ? Math.max(0, (month.getFullYear() - firstMonth.getFullYear()) * 12 + month.getMonth() - firstMonth.getMonth() + 1)
    : range;
  const months = Array.from({ length: monthCount }, (_, index) => new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1));
  const accessible = months.filter((date) => dateKey(date) <= end && dateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0)) >= points[0].date).map((date) => {
    const monthEnd = dateKey(new Date(date.getFullYear(), date.getMonth() + 1, 0));
    const history = points.filter((point) => point.date <= monthEnd);
    const label = date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    return `${label}: ${budgetMoney(history[history.length - 1].value)}`;
  });
  plot.setAttribute("role", "slider");
  plot.setAttribute("aria-valuemin", "0");
  plot.setAttribute("aria-valuemax", String(points.length - 1));
  plot.setAttribute("aria-label", `Net worth history. ${accessible.join("; ")}. Use arrow keys to select recorded dates.`);
  plot.setAttribute("aria-description", "The line is smoothed between recorded dates. The first point may be the starting balance; other values are end-of-day balances.");
  plot.tabIndex = 0;
  const svgNode = (tag, attributes) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attributes).forEach(([name, attribute]) => node.setAttribute(name, String(attribute)));
    return node;
  };
  const svg = svgNode("svg", { class: "budget-worth-graphic", viewBox: `0 0 1000 ${height}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  svg.style.height = `${height}px`;
  const defs = svgNode("defs", {});
  const gradient = svgNode("linearGradient", { id: "budget-worth-gradient", x1: "0", y1: "0", x2: "0", y2: "1" });
  [["0%", ".24"], ["100%", "0"]].forEach(([offset, opacity]) => {
    gradient.append(svgNode("stop", { offset, "stop-color": "#4169e1", "stop-opacity": opacity }));
  });
  defs.append(gradient);
  let path = `M ${coords[0].x} ${coords[0].y}`;
  for (let index = 1; index < coords.length; index++) {
    const previous = coords[index - 1], current = coords[index];
    const middle = (previous.x + current.x) / 2;
    path += ` C ${middle} ${previous.y} ${middle} ${current.y} ${current.x} ${current.y}`;
  }
  const last = coords[coords.length - 1];
  const area = svgNode("path", { class: "budget-worth-area", d: `${path} L ${last.x} ${height} L ${coords[0].x} ${height} Z` });
  const guide = svgNode("line", { class: "budget-worth-guide", x1: last.x, x2: 1000, y1: last.y, y2: last.y });
  const line = svgNode("path", { class: "budget-worth-line", d: path });
  svg.append(defs, area, guide, line);
  const latest = el("span", "budget-worth-dot");
  latest.setAttribute("aria-hidden", "true");
  latest.style.left = `clamp(5px, ${last.x / 10}%, calc(100% - 5px))`;
  latest.style.top = `${last.y}px`;
  const selected = el("span", "budget-worth-selected");
  selected.setAttribute("aria-hidden", "true");
  const labels = el("div", "budget-worth-months");
  const formatDate = (time, options) => new Date(time).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });
  const tickTimes = firstTime === lastTime ? [firstTime] : [firstTime, (firstTime + lastTime) / 2, lastTime];
  tickTimes.forEach((time) => labels.append(el("span", "", formatDate(time, { day: "numeric", month: "short", year: "2-digit" }))));
  plot.append(svg, latest, selected, labels);
  viewport.append(plot);
  const axis = el("div", "budget-worth-axis");
  axis.setAttribute("aria-hidden", "true");
  axis.style.height = `${height}px`;
  const ticks = [];
  for (let offset = -3; offset <= 3; offset++) {
    const tick = amount + offset * step;
    const label = el("span", "budget-axis-tick", budgetAxisMoney(tick));
    label.style.top = `${yFor(tick)}px`;
    axis.append(label);
    ticks.push({ label, y: yFor(tick) });
  }
  const indicator = el("span", "budget-axis-indicator");
  axis.append(indicator);
  const layout = el("div", "budget-plot-layout budget-worth-layout");
  layout.append(viewport, axis);
  chart.panel.append(layout);

  const selectionKey = `${baseline.id || ""}|${baseline.date}|${start}|${end}`;
  let index = budgetWorthSelection?.key === selectionKey
    ? points.findIndex((point, i) => point.date === budgetWorthSelection.date && i === budgetWorthSelection.index) : -1;
  if (index < 0) index = points.length - 1;
  function select(next) {
    index = Math.max(0, Math.min(points.length - 1, next));
    const point = points[index];
    if (active) budgetWorthSelection = { key: selectionKey, date: point.date, index };
    value.textContent = budgetMoney(point.value);
    value.setAttribute("aria-label", `Edit starting net worth; displayed value ${budgetMoney(point.value)}`);
    dateLabel.textContent = `${startsWithBalance && index === 0 ? "Start of " : ""}${formatDate(times[index], { day: "numeric", month: "long", year: "numeric" })}`;
    plot.setAttribute("aria-valuenow", String(index));
    plot.setAttribute("aria-valuetext", `${dateLabel.textContent}: ${budgetMoney(point.value)}`);
    selected.style.left = `clamp(5px, ${coords[index].x / 10}%, calc(100% - 5px))`;
    selected.style.top = `${coords[index].y}px`;
    selected.hidden = index === points.length - 1;
    guide.setAttribute("x1", coords[index].x);
    guide.setAttribute("y1", coords[index].y);
    guide.setAttribute("y2", coords[index].y);
    indicator.textContent = budgetAxisMoney(point.value);
    indicator.style.top = `${coords[index].y}px`;
    ticks.forEach((tick) => { tick.label.hidden = Math.abs(tick.y - coords[index].y) < 16; });
  }
  function selectPointer(event) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const x = Math.max(6, Math.min(994, (event.clientX - rect.left) / rect.width * 1000));
    let nearest = 0;
    for (let i = 1; i < coords.length; i++) if (Math.abs(coords[i].x - x) < Math.abs(coords[nearest].x - x)) nearest = i;
    select(nearest);
  }
  plot.addEventListener("pointermove", selectPointer);
  plot.addEventListener("pointerdown", (event) => {
    selectPointer(event);
    if (plot.setPointerCapture) plot.setPointerCapture(event.pointerId);
  });
  plot.addEventListener("pointerleave", () => {
    if (document.activeElement !== plot) select(points.length - 1);
  });
  plot.addEventListener("keydown", (event) => {
    let next = index;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") next--;
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") next++;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = points.length - 1;
    else return;
    event.preventDefault();
    select(next);
  });
  const oldFocus = document.activeElement;
  if (active && oldFocus && oldFocus.classList && oldFocus.classList.contains("budget-worth-chart")) {
    queueMicrotask(() => {
      if (plot.isConnected && (document.activeElement === oldFocus || document.activeElement === document.body)) plot.focus();
    });
  }
  select(index);
}

function openBudgetNetWorthEditor(baseline, month) {
  if (document.querySelector(".budget-dialog[open]")) return;
  const dialog = el("dialog", "budget-dialog");
  const form = document.createElement("form");
  const title = el("h2", "", baseline ? "Edit starting net worth" : "Set starting net worth");
  title.id = "budget-worth-dialog-title";
  dialog.setAttribute("aria-labelledby", title.id);
  form.append(title, el("p", "budget-muted", "Enter your net worth at the start of this date. Income and spending on or after it are included. Include existing debts; later card debt changes are not included automatically."));
  const fieldset = document.createElement("fieldset");
  fieldset.className = "budget-editor-fieldset";
  const fields = el("div", "budget-form-grid");
  const amountLabel = el("label", "", "Starting net worth (€)");
  const amount = document.createElement("input");
  amount.name = "amount"; amount.type = "number"; amount.step = "0.01";
  amount.min = "-1000000000"; amount.max = "1000000000"; amount.required = true;
  amount.value = baseline?.details?.amount || "";
  amountLabel.append(amount);
  const dateLabel = el("label", "", "Starting date");
  const date = document.createElement("input");
  date.name = "date"; date.type = "date"; date.required = true;
  date.value = baseline?.date || dateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  dateLabel.append(date);
  fields.append(amountLabel, dateLabel);
  const error = el("p", "budget-error");
  error.setAttribute("role", "alert");
  const actions = el("div", "budget-dialog-actions");
  actions.append(budgetButton("Cancel", () => dialog.close()));
  const submit = el("button", "budget-button budget-primary", "Save");
  submit.type = "submit";
  actions.append(submit);
  fieldset.append(fields, actions);
  form.append(error, fieldset);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const amountValue = values.get("amount");
    if (budgetSignedCents(amountValue) === null) {
      error.textContent = "Enter a valid amount with at most two decimal places.";
      return;
    }
    const payload = {
      ...(baseline || {}), kind: "budget", title: "Starting net worth",
      date: values.get("date"), priority: "medium", notes: "", completed: false,
      details: { budget_type: "net_worth", amount: amountValue }
    };
    fieldset.disabled = true;
    error.textContent = "";
    try { await save(payload); dialog.close(); }
    catch (failure) { error.textContent = failure.message; fieldset.disabled = false; }
  });
  showAppDialog(dialog);
}
