"use strict";

const $ = (selector) => document.querySelector(selector);
const names = { calendar: "Overview", event: "Event", todo: "To-do lists", shopping: "Shopping", anniversary: "Anniversaries", document: "Documents", vehicle: "Vehicles", medication: "Medication", pet: "Pets", budget: "Budget", loan: "Loans & mortgage", admin: "Admin" };
const state = { items: [], view: "calendar", month: new Date(), selected: dateKey(new Date()), editing: null, receipts: [], register: false, preview: new URLSearchParams(location.search).has("preview"), user: null, admin: null };
const calendarFilters = { event: true, todo: true, admin: true, anniversary: true };
const busyLoans = new Set();
const form = $("#item-form");
let itemBusy = false;
const recordKinds = ["vehicle", "pet", "document"];
function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function showNotice(message) {
  const notice = $("#notice");
  notice.textContent = message;
  notice.classList.toggle("hidden", !message);
}
function renderTicker() {
  const today = calendarEntries(state.items, dateKey(new Date()))
    .filter((entry) => !(entry.installment ? entry.completed : entry.item.completed))
    .map(({ title }) => title);
  const messages = [];
  if (state.preview) messages.push("Preview: loans are saved on this device; other changes are not saved.");
  if (today.length) messages.push(`Today: ${today[0]}`, ...today.slice(1));
  else messages.push("Today: Nothing planned");
  const ticker = $("#preview-ticker span");
  const content = JSON.stringify(messages);
  if (ticker.dataset.messages !== content) {
    ticker.dataset.messages = content;
    ticker.replaceChildren(...messages.map((message) => el("span", "ticker-message", message)));
    updateTickerSpeed();
  }
}
function updateTickerSpeed() {
  const ticker = $("#preview-ticker > span");
  ticker.style.animationDuration = `${ticker.scrollWidth / 48}s`;
}
window.addEventListener("resize", updateTickerSpeed);
let todayRefreshTimer;
function scheduleTodayRefresh() {
  clearTimeout(todayRefreshTimer);
  const tomorrow = new Date();
  tomorrow.setHours(24, 0, 0, 50);
  todayRefreshTimer = setTimeout(() => {
    if (!state.user) return;
    $("#today-label").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    render();
    scheduleTodayRefresh();
  }, tomorrow.getTime() - Date.now());
}
function openPreviewLoanDatabase() {
  return new Promise((resolve, reject) => {
    let request;
    let blocked = false;
    try { request = indexedDB.open("daymark-preview-loans", 1); }
    catch (_) { reject(new Error("Preview loan storage is unavailable.")); return; }
    request.onupgradeneeded = () => request.result.createObjectStore("loans", { keyPath: "id" });
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
    request.onerror = () => reject(new Error("Could not open preview loan storage."));
    request.onblocked = () => { blocked = true; reject(new Error("Preview loan storage is blocked by another tab.")); };
  });
}
async function previewLoans() {
  const db = await openPreviewLoanDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("loans", "readonly");
    const request = tx.objectStore("loans").getAll();
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(new Error("Could not read preview loans.")); };
  });
}
async function writePreviewLoan(item, expectedVersion, operation = "save") {
  const db = await openPreviewLoanDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("loans", "readwrite");
    const store = tx.objectStore("loans");
    let failure = "";
    let saved = item;
    const request = store.get(item.id);
    request.onsuccess = () => {
      const current = request.result;
      if (expectedVersion === null ? !!current : !current || current.updated_at !== expectedVersion) {
        failure = "This preview loan changed elsewhere. Reload and try again.";
        tx.abort();
      } else if (operation === "delete") store.delete(item.id);
      else {
        try { saved = loanPrepareUpdate(current || null, item); store.put(saved); }
        catch (error) { failure = error.message; tx.abort(); }
      }
    };
    tx.oncomplete = () => { db.close(); resolve(saved); };
    tx.onabort = tx.onerror = () => {
      db.close();
      reject(new Error(failure || "Could not save preview loans on this device."));
    };
  });
}
function payload(item) {
  const { kind, title, date, priority, notes, completed, details } = item;
  return { kind, title, date: date || null, priority, notes, completed, details };
}
async function save(item, { renderAfter = true } = {}) {
  const existing = item.id && state.items.find((entry) => entry.id === item.id);
  const locked = item.id && (item.kind === "loan" || existing?.kind === "loan");
  if (locked) {
    if (busyLoans.has(item.id)) throw new Error("This loan is being updated. Please wait.");
    const current = existing;
    if (!current) throw new Error("This loan no longer exists.");
    if (current.updated_at !== item.updated_at) throw new Error("This loan changed. Close and reopen it before saving.");
    busyLoans.add(item.id);
  }
  try {
    if (existing?.kind === "loan" && item.kind !== "loan") throw new Error("A loan cannot be changed to another category.");
    if (item.kind === "loan") item = loanPrepareUpdate(existing?.kind === "loan" ? existing : null, item);
    let saved = item;
    if (state.preview) {
      if (item.kind === "loan") {
        saved = { ...item, id: item.id || crypto.randomUUID(), updated_at: `preview-${crypto.randomUUID()}` };
        saved = await writePreviewLoan(saved, locked ? item.updated_at : null);
      } else if (!item.id) item.id = crypto.randomUUID();
      state.items = [saved, ...state.items.filter((entry) => entry.id !== saved.id)];
    } else {
      saved = await api(item.id ? `/api/items/${encodeURIComponent(item.id)}` : "/api/items", {
        method: item.id ? "PUT" : "POST", body: JSON.stringify(payload(item)),
        headers: locked && item.updated_at ? { "X-Item-Version": item.updated_at } : {}
      });
      state.items = [saved, ...state.items.filter((entry) => entry.id !== saved.id)];
    }
    if (renderAfter) render();
    return saved;
  } finally {
    if (locked) busyLoans.delete(item.id);
  }
}
async function remove(item) {
  const locked = item.kind === "loan" && item.id;
  if (locked) {
    if (busyLoans.has(item.id)) throw new Error("This loan is being updated. Please wait.");
    const current = state.items.find((entry) => entry.id === item.id);
    if (!current || current.updated_at !== item.updated_at) throw new Error("This loan changed or no longer exists. Reload before deleting it.");
    busyLoans.add(item.id);
  }
  try {
  await ensureShoppingListBeforeItemRemoval(item);
  if (state.preview && item.details?.entity_type === "record" && state.items.some((entry) => entry.details?.parent_id === item.id)) {
    throw new Error("Remove linked activities before deleting this record.");
  }
  if (state.preview && item.kind === "loan") await writePreviewLoan(item, item.updated_at, "delete");
  if (!state.preview) await api(`/api/items/${encodeURIComponent(item.id)}`, {
    method: "DELETE", headers: locked && item.updated_at ? { "X-Item-Version": item.updated_at } : {}
  });
  state.items = state.items.filter((entry) => entry.id !== item.id);
  render();
  } finally { if (locked) busyLoans.delete(item.id); }
}
function itemDescription(item) {
  const parts = [names[item.kind] || item.kind];
  if (item.date) parts.push(parseDate(item.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }));
  if (item.kind === "todo" && item.details.list) parts.push(item.details.list);
  if (item.kind === "budget" && item.details.amount) parts.push(`${item.details.direction === "income" ? "+" : "−"}${euro.format(Number(item.details.amount))}`);
  if (item.kind === "loan" && item.details.principal) parts.push(`${euro.format(Number(item.details.principal))} principal`);
  if (item.kind === "medication" && item.details.doses_per_day) parts.push(`${item.details.doses_per_day} times per day`);
  return parts.join(" · ");
}
function itemRow(item, list = false, occurrenceDate = item.date) {
  const row = el("div", `${list ? "list-entry" : "day-entry"}${item.completed ? " item-done" : ""}`);
  row.dataset.itemId = item.id;
  const check = el("button", `check${item.completed ? " checked" : ""}`, item.completed ? "✓" : "");
  check.type = "button";
  check.setAttribute("aria-label", `${item.completed ? "Mark incomplete" : "Mark complete"} ${item.title}`);
  check.setAttribute("aria-pressed", String(item.completed));
  check.addEventListener("click", async (event) => {
    check.disabled = true;
    try {
      await save({ ...item, completed: !item.completed });
      if (event.detail === 0) {
        const updated = [...document.querySelectorAll(".day-entry, .list-entry")].find((entry) => entry.dataset.itemId === String(item.id));
        updated?.querySelector(".check")?.focus();
      }
    } catch (error) { check.disabled = false; showNotice(error.message); }
  });
  const content = el("button", "item-content");
  content.type = "button";
  content.append(el("strong", "", item.title), el("small", "", list ? itemDescription(item) : (occurrenceDate ? parseDate(occurrenceDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "")));
  content.addEventListener("click", () => editItem(item));
  if (!["anniversary", "medication"].includes(item.kind) && !item.details?.budget_type) row.append(check);
  else if (!list) row.append(el("span", "day-check-spacer"));
  row.append(content);
  if (item.kind !== "medication" && (list || item.date)) row.append(el("span", `priority ${item.priority}`, `${item.priority} priority`));
  return row;
}
function editItem(item) {
  if (item.kind === "anniversary") { openAnniversary(item); return; }
  if (item.kind === "medication") { openMedication(item); return; }
  if (item.kind === "budget" && item.details?.budget_type === "transaction") { openBudgetTransaction(item); return; }
  if (item.kind === "budget" && item.details?.budget_type === "card") { openBudgetCard(item); return; }
  if (item.kind === "loan") { openLoanEditor(item); return; }
  if (item.details?.entity_type === "record") { openRecord(item.kind, item); return; }
  if (item.details?.entity_type === "activity") {
    const parent = state.items.find((entry) => entry.id === item.details.parent_id);
    if (!parent) { showNotice("The linked record could not be found."); return; }
    openRecordActivity(parent, item);
    return;
  }
  openItem(item);
}
function calendarRow(entry) {
  if (entry.installment) return loanCalendarRow(entry);
  if (!entry.derived) return entry.item.kind === "todo" ? todoRow(entry.item) : itemRow(entry.item, false, entry.date);
  const row = el("div", "day-entry");
  const content = el("button", "item-content");
  content.type = "button";
  content.append(el("strong", "", entry.title), el("small", "", parseDate(entry.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })));
  content.addEventListener("click", () => editItem(entry.item));
  row.append(el("span", "day-check-spacer"), content);
  if (!["medication", "budget"].includes(entry.item.kind)) row.append(el("span", `priority ${entry.item.priority}`, `${entry.item.priority} priority`));
  return row;
}
async function completeLoanInstallment(id, number) {
  const item = state.items.find((entry) => entry.id === id && entry.kind === "loan");
  if (!item) throw new Error("This loan no longer exists.");
  await save(loanInstallmentUpdate(item, number));
}
async function retryLoanBaseline(id) {
  const item = state.items.find((entry) => entry.id === id && entry.loanBaselinePending);
  if (!item) throw new Error("This loan no longer needs migration.");
  await save(item.loanBaselinePending);
}
function loanCalendarRow(entry) {
  const row = el("div", `day-entry${entry.completed ? " item-done" : ""}`);
  const check = el("button", `check${entry.completed ? " checked" : ""}`, entry.completed ? "✓" : "");
  check.type = "button";
  check.disabled = entry.completed || !entry.next;
  const status = entry.completed ? "Paid; change the paid count in Edit to correct it" : entry.next ? "Mark installment paid" : "Complete earlier installments first";
  check.title = status;
  check.setAttribute("aria-label", `${status}: ${entry.title}`);
  check.setAttribute("aria-pressed", String(entry.completed));
  check.addEventListener("click", async () => {
    check.disabled = true;
    try { await completeLoanInstallment(entry.item.id, entry.installment.number); }
    catch (error) { check.disabled = false; showNotice(error.message); }
  });
  const content = el("button", "item-content");
  content.type = "button";
  content.append(el("strong", "", entry.title), el("small", "", `${loanMoney(entry.installment.payment)} · ${entry.completed ? "Paid" : entry.next ? "Unpaid" : "Unpaid · earlier installment required"}`));
  content.addEventListener("click", () => openLoanInstallment(entry.item.id, entry.installment.number));
  row.append(check, content);
  return row;
}
function openLoanInstallment(id, number) {
  const item = state.items.find((entry) => entry.id === id && entry.kind === "loan");
  const calculation = item && loanItemCalculation(item);
  const payment = calculation?.schedule[number - 1];
  if (!payment) { showNotice("This installment no longer exists."); return; }
  const dialog = el("dialog", "loan-dialog");
  const panel = el("section", "showcase-panel");
  const heading = el("h2", "showcase-title", `${item.title} · installment ${number}`);
  heading.id = "loan-installment-title";
  dialog.setAttribute("aria-labelledby", heading.id);
  const paid = number <= calculation.paymentsMade;
  panel.append(heading, el("p", "", `${loanDateLabel(payment.date)} · ${paid ? "Paid" : "Unpaid"}`),
    el("p", "", `Payment ${loanMoney(payment.payment)} · Principal ${loanMoney(payment.principal)} · Interest ${loanMoney(payment.interest)} · Balance after payment ${loanMoney(payment.balance)}`));
  const error = el("p", "loan-error");
  error.setAttribute("role", "alert");
  const actions = el("div", "showcase-actions");
  const complete = loanButton(paid ? "Paid" : "Mark paid", async () => {
    complete.disabled = edit.disabled = close.disabled = true;
    try { await completeLoanInstallment(id, number); dialog.close(); }
    catch (failure) { error.textContent = failure.message; complete.disabled = edit.disabled = close.disabled = false; }
  });
  complete.disabled = paid || number !== calculation.paymentsMade + 1;
  if (complete.disabled) complete.title = paid ? "Correct paid count in Edit loan." : "Complete earlier installments first.";
  const edit = loanButton("Edit loan", () => { dialog.close(); const current = state.items.find((entry) => entry.id === id); if (current) openLoanEditor(current); });
  const close = loanButton("Close", () => dialog.close());
  actions.append(complete, edit, close);
  panel.append(error, actions);
  dialog.append(panel);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", (event) => { if (close.disabled) event.preventDefault(); });
  showAppDialog(dialog);
}
function renderCalendar() {
  const year = state.month.getFullYear(), month = state.month.getMonth();
  $("#month-title").textContent = state.month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const count = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;
  const grid = $("#calendar-grid");
  grid.replaceChildren();
  for (let i = 0; i < count; i++) {
    const day = new Date(year, month, i - offset + 1), key = dateKey(day);
    const cell = el("div", `calendar-day${day.getMonth() !== month ? " outside" : ""}${key === state.selected ? " selected" : ""}`);
    cell.tabIndex = 0;
    cell.setAttribute("role", "button");
    cell.setAttribute("aria-label", day.toLocaleDateString("en-GB", { dateStyle: "full" }));
    cell.append(el("span", `date-number${key === dateKey(new Date()) ? " is-today" : ""}`, String(day.getDate())));
    const items = calendarEntries(state.items, key).filter(({ item }) => calendarFilters[calendarGroup(item.kind)]);
    items.slice(0, 3).forEach(({ item, title, derived, installment, completed }) => {
      const { priority, imminent } = priorityAppearance(item, key);
      const hasPriority = !["medication", "budget", "loan"].includes(item.kind);
      const priorityClass = hasPriority ? ` priority-${priority}${imminent ? " imminent" : ""}` : "";
      const entry = el("button", `calendar-entry ${item.kind}${priorityClass}${(installment ? completed : item.completed) ? " done" : ""}`);
      if (hasPriority) entry.append(el("span", "priority-mark", priority === "high" ? "!!" : priority === "medium" ? "!" : "·"));
      entry.append(document.createTextNode(title));
      entry.setAttribute("aria-label", installment ? `${title}, ${completed ? "paid" : "unpaid"}` : hasPriority ? `${title}, ${priority} priority${imminent ? ", due soon or overdue" : ""}` : title);
      entry.type = "button"; entry.draggable = !derived;
      entry.addEventListener("click", (event) => { event.stopPropagation(); if (installment) openLoanInstallment(item.id, installment.number); else editItem(item); });
      if (!derived) entry.addEventListener("dragstart", (event) => event.dataTransfer.setData("text/plain", item.id));
      cell.append(entry);
    });
    if (items.length > 3) cell.append(el("span", "more-items", `+ ${items.length - 3} more`));
    const select = () => {
      state.selected = key; renderCalendar(); renderDay();
      if (window.innerWidth <= 1100) document.querySelector(".day-card").scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "start" });
    };
    cell.addEventListener("click", select);
    cell.addEventListener("keydown", (event) => { if (event.target === cell && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); select(); } });
    cell.addEventListener("dragover", (event) => event.preventDefault());
    cell.addEventListener("dragenter", () => cell.classList.add("drop-target"));
    cell.addEventListener("dragleave", (event) => {
      if (!cell.contains(event.relatedTarget)) cell.classList.remove("drop-target");
    });
    cell.addEventListener("drop", async (event) => {
      event.preventDefault();
      cell.classList.remove("drop-target");
      const item = state.items.find((entry) => entry.id === event.dataTransfer.getData("text/plain"));
      if (!item) return;
      let newDate = key;
      if (item.kind === "anniversary") {
        newDate = item.date.slice(0, 4) + key.slice(4);
        if (dateKey(parseDate(newDate)) !== newDate) {
          showNotice("That anniversary's original year does not have February 29. Edit the original date instead.");
          return;
        }
      }
      try { await save({ ...item, date: newDate }); } catch (error) { showNotice(error.message); }
    });
    grid.append(cell);
  }
}
function renderDay() {
  if (typeof activateFeedView === "function") activateFeedView(state.view, state.selected);
  const selected = parseDate(state.selected);
  $("#day-title").textContent = state.selected === dateKey(new Date()) ? "Today" : selected.toLocaleDateString("en-GB", { weekday: "long" });
  $("#day-subtitle").textContent = selected.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const items = calendarEntries(state.items, state.selected);
  const container = $("#day-items");
  const tasks = items.filter((entry) => entry.item.kind === "todo");
  const plans = items.filter((entry) => !["todo", "anniversary"].includes(entry.item.kind));
  const anniversaries = items.filter((entry) => entry.item.kind === "anniversary");
  const motionRows = [];
  const section = (title, entries, empty) => {
    const group = el("section", "day-section");
    const heading = el("h4", "day-section-title", title);
    group.append(heading);
    if (entries.length) entries.forEach((entry) => {
      const row = calendarRow(entry);
      group.append(row);
      if (entry.item.kind !== "shopping") motionRows.push([row, JSON.stringify([entry.item.id, entry.title, entry.derived])]);
    });
    else group.append(el("p", "day-section-empty", empty));
    return group;
  };
  const sections = [
    section("Tasks", tasks, "No tasks for this day."),
    section("Events", plans, "No events for this day.")
  ];
  if (anniversaries.length) sections.push(section("🎂 Anniversaries", anniversaries, ""));
  container.replaceChildren(...sections);
  animateFeedRows(`day:${state.selected}`, motionRows, { translate: false });
}
function renderList() {
  const items = state.items.filter((item) => item.kind === state.view);
  $("#list-title").textContent = names[state.view];
  $(".list-header").classList.toggle("hidden", ["budget", "loan", "vehicle"].includes(state.view));
  const addLabels = {
    todo: "+ Add to-do", shopping: "+ Add shopping list", anniversary: "+ Add birthday",
    document: "+ Add document", vehicle: "+ Add vehicle", pet: "+ Add pet", loan: "+ Add property or loan"
  };
  $("#add-button .magnetic-label").textContent = addLabels[state.view] || "+ Add new";
  $("#list-count").textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
  if (state.view === "shopping") {
    const listCount = new Set(items.map((item) => item.details?.list?.trim() || "Shopping list")).size;
    $("#list-count").textContent = `${listCount} ${listCount === 1 ? "list" : "lists"}`;
  }
  if (recordKinds.includes(state.view)) renderRecords(state.view);
  else if (state.view === "shopping") renderShopping(items);
  else if (state.view === "anniversary") renderAnniversaries(items);
  else if (state.view === "todo") renderTodos(items);
  else if (state.view === "budget") renderBudget();
  else if (state.view === "loan") renderLoans(items);
  else {
    const rows = items.map((item) => [itemRow(item, true), item.id]);
    $("#list-items").replaceChildren(...(rows.length ? rows.map(([row]) => row) : [el("p", "empty", "No items yet.")]));
    if (typeof animateFeedRows === "function") animateFeedRows(`list:${state.view}`, rows);
  }
  const summary = $("#finance-summary");
  summary.classList.add("hidden");
}
function renderAdmin() {
  const container = $("#admin-view");
  container.replaceChildren();
  if (!state.admin) {
    const loading = el("div", "admin-section");
    loading.setAttribute("role", "status");
    loading.setAttribute("aria-label", "Loading admin settings");
    for (let i = 0; i < 3; i++) loading.append(el("div", "loading-placeholder"));
    container.append(loading);
    return;
  }
  const settings = el("section", "admin-section");
  settings.append(el("h2", "", "Registration"), el("p", "", "Control whether new accounts can be created."));
  const settingRow = el("div", "admin-setting");
  const settingInfo = el("div", "admin-setting-info");
  settingInfo.append(el("strong", "", state.admin.registration_open ? "Registration is open" : "Registration is paused"));
  const settingButton = el("button", "admin-action", state.admin.registration_open ? "Pause registration" : "Open registration");
  settingButton.type = "button";
  settingButton.addEventListener("click", async () => {
    const registrationOpen = !state.admin.registration_open;
    settingButton.disabled = true;
    try {
      if (!state.preview) await api("/api/admin/registration", { method: "PUT", body: JSON.stringify({ registration_open: registrationOpen }) });
      state.admin.registration_open = registrationOpen;
      renderAdmin();
    } catch (error) { settingButton.disabled = false; showNotice(error.message); }
  });
  settingRow.append(settingInfo, settingButton);
  settings.append(settingRow);
  const accounts = el("section", "admin-section");
  accounts.append(el("h2", "", "Accounts"), el("p", "", "Account access only. Planner contents remain private."));
  const motionRows = [];
  state.admin.users.forEach((user) => {
    const row = el("div", "admin-user");
    const info = el("div", "admin-user-info");
    info.append(el("strong", "", user.email), el("small", "", user.is_admin ? "Administrator" : (user.is_active ? "Active" : "Disabled")));
    const action = el("button", "admin-action", user.is_active ? "Disable" : "Enable");
    action.type = "button";
    action.disabled = user.is_admin;
    if (user.is_admin) action.title = "Administrator accounts cannot be disabled.";
    action.addEventListener("click", async () => {
      if (user.is_active && !confirm(`Disable access for ${user.email}?`)) return;
      action.disabled = true;
      try {
        if (!state.preview) await api(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: "PUT", body: JSON.stringify({ is_active: !user.is_active }) });
        user.is_active = !user.is_active;
        renderAdmin();
      } catch (error) { action.disabled = false; showNotice(error.message); }
    });
    row.append(info, action);
    accounts.append(row);
    motionRows.push([row, user.id]);
  });
  container.append(settings, accounts);
  animateFeedRows("admin:users", motionRows);
}
async function loadAdmin() {
  try {
    state.admin = state.preview
      ? { registration_open: true, users: [{ id: "demo-admin", email: state.user.email, is_admin: true, is_active: true }, { id: "demo-user", email: "member@example.com", is_admin: false, is_active: true }] }
      : await api("/api/admin");
    if (state.view === "admin") renderAdmin();
  } catch (error) {
    const container = $("#admin-view");
    container.replaceChildren(el("p", "error", error.message));
    const retry = el("button", "secondary", "Try again");
    retry.addEventListener("click", loadAdmin);
    container.append(retry);
  }
}
function render() {
  if (typeof activateFeedView === "function") activateFeedView(state.view, state.selected);
  renderTicker();
  const overview = state.view === "calendar";
  const admin = state.view === "admin";
  if (overview) $("#add-button .magnetic-label").textContent = "+ Add new";
  $("#overview").classList.toggle("hidden", !overview);
  $("#list-view").classList.toggle("hidden", overview || admin);
  $("#admin-view").classList.toggle("hidden", !admin);
  $("#add-button").classList.toggle("hidden", admin || state.view === "budget");
  $("#budget-heading-actions").classList.toggle("hidden", state.view !== "budget");
  $("#heading-title").textContent = overview ? "Overview" : names[state.view];
  $("#heading-subtitle").textContent = overview ? "Your plans, all in one place." : admin ? "Manage registration and account access." : state.view === "budget" ? "A personal overview of what comes in and goes out." : "Keep everything organised in one place.";
  $("#heading-subtitle").classList.toggle("hidden", state.view === "loan");
  $("#overview-stats").classList.toggle("hidden", !overview);
  document.querySelectorAll(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === state.view));
  if (admin) { renderAdmin(); return; }
  if (!overview) { renderList(); return; }
  const monthPrefix = dateKey(new Date(state.month.getFullYear(), state.month.getMonth(), 1)).slice(0, 7);
  const monthCount = state.items.filter((item) => {
    const days = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 0).getDate();
    return Array.from({ length: days }, (_, index) => `${monthPrefix}-${String(index + 1).padStart(2, "0")}`).some((day) => calendarEntries([item], day).length);
  }).length;
  const openCount = state.items.filter((item) => item.kind === "todo" && !item.completed).length;
  const upcomingCount = upcomingTasks(state.items).length;
  $("#stat-month").textContent = `${monthCount} ${monthCount === 1 ? "Event" : "Events"}`;
  $("#stat-todo").textContent = `${openCount} ${openCount === 1 ? "Task" : "Tasks"}`;
  $("#stat-upcoming").textContent = `${upcomingCount} ${upcomingCount === 1 ? "Task" : "Tasks"}`;
  renderCalendar(); renderDay();
}
function field(label, key, type, value, options = {}) {
  const wrapper = el("label", "", label);
  const input = document.createElement(type === "select" ? "select" : "input");
  input.name = `extra_${key}`;
  if (type !== "select") input.type = type;
  if (options.min !== undefined) input.min = options.min;
  if (options.max !== undefined) input.max = options.max;
  if (options.step !== undefined) input.step = options.step;
  if (options.choices) options.choices.forEach(([val, text]) => { const option = el("option", "", text); option.value = val; input.append(option); });
  if (value !== undefined && value !== null) input.value = value;
  wrapper.append(input);
  return wrapper;
}
function renderExtras(kind, details = {}) {
  const box = $("#extra-fields"); box.replaceChildren(); box.oninput = null;
  const add = (label, key, type = "text", options) => box.append(field(label, key, type, details[key], options));
  if (kind === "event") { add("Time", "time", "time"); add("Location", "location"); }
  if (kind === "anniversary") { add("Person or people", "person"); box.append(el("p", "full muted", "Repeats every year. February 29 falls on February 28 in non-leap years.")); }
  if (kind === "shopping") { add("List name", "list"); box.lastElementChild.hidden = true; add("Quantity", "quantity"); }
  if (kind === "document") { add("Document type", "document_type"); add("Reference", "reference"); }
  if (kind === "vehicle") {
    add("Vehicle / registration", "vehicle"); add("Mileage (km)", "mileage", "number", { min: 0, step: 1 });
    add("Record type", "record_type", "select", { choices: [["maintenance", "Maintenance"], ["repair", "Repair"], ["vehicle", "Vehicle details"]] });
    const label = el("label", "", "Receipt photos");
    const input = document.createElement("input"); input.type = "file"; input.accept = "image/png,image/jpeg,image/webp"; input.multiple = true;
    input.addEventListener("change", async () => {
      try {
        const files = Array.from(input.files);
        if (files.some((file) => !["image/png", "image/jpeg", "image/webp"].includes(file.type))) throw new Error("Choose PNG, JPEG or WebP images.");
        const images = await Promise.all(files.map((file) => new Promise((resolve, reject) => {
          const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error("Could not read image.")); reader.readAsDataURL(file);
        })));
        if ([...state.receipts, ...images].reduce((sum, image) => sum + image.length, 0) > 3 * 1024 * 1024) throw new Error("Receipt photos must total less than 3 MB.");
        state.receipts.push(...images); renderReceiptList();
      } catch (error) { $("#form-error").textContent = error.message; }
      input.value = "";
    });
    label.append(input); box.append(label);
    const list = el("div", "full"); list.id = "receipt-list"; box.append(list); renderReceiptList();
  }
  if (kind === "medication") { add("Doses per day", "doses_per_day", "number", { min: 1, max: 100, step: 1 }); add("Dosage", "dosage"); }
  if (kind === "pet") { add("Pet name", "pet_name"); add("Type / breed", "breed"); }
  if (kind === "budget") { add("Type", "direction", "select", { choices: [["expense", "Expense"], ["income", "Income"]] }); add("Amount (€)", "amount", "number", { min: 0, step: "0.01" }); }
  if (kind === "loan") {
    add("Principal (€)", "principal", "number", { min: 0, step: "0.01" });
    add("Annual interest rate (%)", "interest", "number", { min: 0, max: 100, step: "0.001" });
    add("Term (years)", "years", "number", { min: 0.01, max: 100, step: "0.01" });
    const result = el("p", "full muted", "Enter values to estimate your monthly payment."); box.append(result);
    const update = () => {
      const principal = Number(form.elements.extra_principal.value), interest = Number(form.elements.extra_interest.value), years = Number(form.elements.extra_years.value);
      const payment = mortgagePayment(principal, interest, years);
      result.textContent = payment === null ? "Enter values to estimate your monthly payment." : `Estimated monthly payment: ${euro.format(payment)}. Principal and interest only; excludes fees, taxes and insurance.`;
    };
    box.oninput = update; update();
  }
}
function renderReceiptList() {
  const list = $("#receipt-list"); if (!list) return;
  list.replaceChildren();
  state.receipts.forEach((source, index) => {
    const row = el("div", "receipt"), image = document.createElement("img");
    image.src = source; image.alt = `Receipt ${index + 1}`;
    const removeButton = el("button", "", "Remove"); removeButton.type = "button";
    removeButton.addEventListener("click", () => { state.receipts.splice(index, 1); renderReceiptList(); });
    row.append(image, removeButton); list.append(row);
  });
}
function openItem(item = null, date = null) {
  const origin = document.activeElement;
  state.editing = item; form.reset(); $("#form-error").textContent = "";
  $("#save-status").textContent = "";
  state.receipts = [...(item?.details?.receipts || [])];
  form.elements.title.value = item?.title || "";
  form.elements.kind.value = item?.kind || (state.view === "calendar" ? "event" : state.view);
  form.elements.date.value = item?.date || date || "";
  form.elements.priority.value = item?.priority || "medium";
  form.elements.notes.value = item?.notes || "";
  const calendarEvent = !item && state.view === "calendar";
  form.elements.kind.parentElement.hidden = true;
  form.classList.toggle("calendar-event-editor", calendarEvent || form.elements.kind.value === "todo");
  $("#delete-button").classList.toggle("hidden", !item);
  updateItemLabels();
  renderExtras(form.elements.kind.value, item?.details);
  if (item) mountItemShowcase($("#item-dialog"), form, item, { isEditorBusy: () => itemBusy });
  showAppDialog($("#item-dialog"));
  animateFromOrigin($("#item-dialog"), origin);
}
function updateItemLabels() {
  const kind = form.elements.kind.value;
  const labels = {
    event: ["event", "Event name", "Date"],
    todo: ["task", "Task name", "Due date"],
    shopping: ["shopping item", "Item name", "Shopping date"],
    anniversary: ["anniversary", "Occasion", "Anniversary date"],
    document: ["document", "Document name", "Date"],
    vehicle: ["vehicle entry", "Entry name", "Date"],
    medication: ["medication", "Medication name", "Start date"],
    pet: ["pet entry", "Entry name", "Date"],
    budget: ["transaction", "Transaction name", "Date"],
    loan: ["loan or mortgage", "Name", "Date"]
  };
  const [name, title, date] = labels[kind];
  $("#dialog-title").textContent = `${state.editing ? "Edit" : "Add"} ${name}`;
  form.elements.title.parentElement.firstChild.textContent = title;
  form.elements.title.placeholder = kind === "event" ? "What is happening?" : kind === "todo" ? "What needs done?" : "What would you like to remember?";
  form.elements.date.parentElement.firstChild.textContent = date;
  form.elements.date.parentElement.hidden = kind === "shopping";
  form.elements.notes.parentElement.firstChild.textContent = kind === "todo" ? "Task details" : kind === "event" ? "Details" : "Notes";
  form.elements.notes.parentElement.hidden = kind === "shopping";
  form.elements.date.required = kind === "anniversary";
  form.elements.priority.parentElement.hidden = ["anniversary", "shopping", "budget", "loan"].includes(kind);
}
$("#kind-select").addEventListener("change", () => {
  state.receipts = [];
  if (!state.editing && recordKinds.includes(form.elements.kind.value)) {
    const kind = form.elements.kind.value;
    $("#item-dialog").close();
    openRecord(kind);
    return;
  }
  if (!state.editing && form.elements.kind.value === "anniversary") {
    $("#item-dialog").close();
    openAnniversary();
    return;
  }
  if (!state.editing && form.elements.kind.value === "budget") {
    const selectedDate = form.elements.date.value;
    $("#item-dialog").close();
    openBudgetTransaction(null, selectedDate);
    return;
  }
  if (!state.editing && form.elements.kind.value === "loan") {
    $("#item-dialog").close();
    openLoanEditor();
    return;
  }
  updateItemLabels();
  renderExtras(form.elements.kind.value);
});
form.addEventListener("submit", async (event) => {
  event.preventDefault(); $("#form-error").textContent = "";
  if (itemBusy) return;
  const details = { ...(state.editing?.details || {}) };
  for (const element of form.querySelectorAll("[name^=extra_]")) details[element.name.slice(6)] = element.value;
  if (form.elements.kind.value === "vehicle") details.receipts = state.receipts;
  const item = { id: state.editing?.id, kind: form.elements.kind.value, title: form.elements.title.value.trim(), date: form.elements.date.value || null, priority: form.elements.priority.value, notes: form.elements.notes.value, completed: state.editing?.completed || false, details };
  if (!item.title) { $("#form-error").textContent = "Please enter a title."; return; }
  if (!state.editing && recordKinds.includes(item.kind)) {
    $("#item-dialog").close();
    openRecord(item.kind);
    return;
  }
  const button = $("#save-button");
  itemBusy = true;
  button.disabled = true;
  $(".form-grid").inert = true;
  $("#close-dialog").disabled = true;
  $("#cancel-dialog").disabled = true;
  $("#delete-button").disabled = true;
  $("#save-status").textContent = "Saving item.";
  try {
    await save(item);
    $("#save-status").textContent = state.preview ? "Saved in preview only." : "Item saved.";
    $("#item-dialog").close();
  } catch (error) {
    $("#save-status").textContent = "";
    $("#form-error").textContent = error.message;
  } finally {
    itemBusy = false;
    button.disabled = false;
    $(".form-grid").inert = false;
    $("#close-dialog").disabled = false;
    $("#cancel-dialog").disabled = false;
    $("#delete-button").disabled = false;
  }
});
setupHoldToConfirm($("#delete-button"), async () => {
  if (!state.editing || itemBusy || $("#delete-button").disabled) return;
  const button = $("#delete-button");
  itemBusy = true;
  button.disabled = true;
  $("#save-button").disabled = $("#close-dialog").disabled = $("#cancel-dialog").disabled = true;
  $(".form-grid").inert = true;
  try { await remove(state.editing); $("#item-dialog").close(); } catch (error) { $("#form-error").textContent = error.message; }
  finally {
    itemBusy = false;
    button.disabled = $("#save-button").disabled = $("#close-dialog").disabled = $("#cancel-dialog").disabled = false;
    $(".form-grid").inert = false;
  }
});
$("#close-dialog").addEventListener("click", () => $("#item-dialog").close());
$("#cancel-dialog").addEventListener("click", () => $("#item-dialog").close());
$("#item-dialog").addEventListener("cancel", (event) => { if (itemBusy) event.preventDefault(); });
$("#add-button").addEventListener("click", () => {
  if (recordKinds.includes(state.view)) openRecord(state.view);
  else if (state.view === "anniversary") openAnniversary();
  else if (state.view === "shopping") openShoppingList();
  else if (state.view === "medication") openMedication();
  else if (state.view === "budget") openBudgetTransaction();
  else if (state.view === "loan") openLoanEditor();
  else openItem();
});
$("#budget-add-transaction").addEventListener("click", () => openBudgetTransaction());
$("#budget-add-card").addEventListener("click", () => openBudgetCard());
$("#add-day").addEventListener("click", () => openItem(null, state.selected));
$("#prev-month").addEventListener("click", () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1); render(); });
$("#next-month").addEventListener("click", () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1); render(); });
$("#today-button").addEventListener("click", () => { state.month = new Date(); state.selected = dateKey(new Date()); render(); });
const clearControls = $("#calendar-clear-controls");
const clearMenu = $("#clear-month");
const clearDay = $("#clear-day");
let cancelClearMonthHold = () => {};
function setClearMenu(open) {
  clearControls.classList.toggle("is-open", open);
  clearDay.setAttribute("aria-expanded", String(open));
  clearMenu.inert = !open;
  if (!open) cancelClearMonthHold();
}
clearControls.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") setClearMenu(true); });
clearDay.addEventListener("pointerdown", (event) => { if (event.pointerType !== "mouse") setClearMenu(true); });
clearControls.addEventListener("pointerleave", (event) => {
  if (event.pointerType === "mouse" && !clearControls.contains(document.activeElement)) setClearMenu(false);
});
clearControls.addEventListener("focusin", (event) => { if (!clearControls.contains(event.relatedTarget)) setClearMenu(true); });
clearControls.addEventListener("focusout", (event) => { if (!clearControls.contains(event.relatedTarget) && !clearControls.matches(":hover")) setClearMenu(false); });
clearControls.addEventListener("keydown", (event) => {
  if (event.key === "Escape") { setClearMenu(false); clearDay.focus(); }
});
async function clearCalendarPeriod(start, end, label) {
  const items = completableCalendarItems(state.items, start, end);
  if (!items.length) { showNotice(`No open items to complete for ${label}.`); return; }
  const buttons = clearControls.querySelectorAll("button");
  buttons.forEach((button) => { button.disabled = true; });
  let completed = 0;
  try {
    for (const item of items) {
      await save({ ...item, completed: true }, { renderAfter: false });
      completed++;
    }
    showNotice("");
  } catch (error) {
    showNotice(`Completed ${completed} of ${items.length} items. ${error.message}`);
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
    render();
  }
}
setupHoldToConfirm(clearDay, () => clearCalendarPeriod(state.selected, state.selected, parseDate(state.selected).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })), "Mark open items on the selected day complete? Loan installments must be completed individually.");
cancelClearMonthHold = setupHoldToConfirm(clearMenu, () => {
  const year = state.month.getFullYear(), month = state.month.getMonth();
  clearCalendarPeriod(dateKey(new Date(year, month, 1)), dateKey(new Date(year, month + 1, 0)), state.month.toLocaleDateString("en-GB", { month: "long", year: "numeric" }));
}, "Mark open items in this month complete? Loan installments must be completed individually.", 2700);
$("#open-tasks").addEventListener("click", () => {
  const open = state.items.filter((item) => item.kind === "todo" && !item.completed);
  document.querySelector('[data-view="todo"]').click();
  if (open.length === 1) {
    const row = [...document.querySelectorAll("#list-items .todo-row")].find((entry) => entry.dataset.todoId === String(open[0].id));
    if (row) {
      row.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "center" });
      row.querySelector(".todo-check")?.focus({ preventScroll: true });
    }
  }
});
document.querySelectorAll("[data-calendar-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    const group = button.dataset.calendarFilter;
    calendarFilters[group] = !calendarFilters[group];
    button.setAttribute("aria-pressed", String(calendarFilters[group]));
    renderCalendar();
  });
});
function setMenu(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#menu-button").setAttribute("aria-expanded", String(open));
}
$("#menu-button").addEventListener("click", () => setMenu(!$("#sidebar").classList.contains("open")));
document.addEventListener("click", (event) => {
  if ($("#sidebar").classList.contains("open") && !$("#sidebar").contains(event.target) && !$("#menu-button").contains(event.target)) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && $("#sidebar").classList.contains("open")) { setMenu(false); $("#menu-button").focus(); }
});
$("#nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]"); if (!button) return;
  const previous = $("#nav .nav-item.active");
  state.view = button.dataset.view; setMenu(false); render();
  glideNavigation(previous, button);
  if (state.view === "admin" && !state.admin) loadAdmin();
});
$("#auth-switch").addEventListener("click", () => {
  state.register = !state.register; $("#auth-submit").textContent = state.register ? "Create account ↗" : "Sign in ↗";
  $("#auth-switch").textContent = state.register ? "Already have an account? Sign in" : "New here? Create an account";
  $("#auth-error").textContent = "";
});
$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault(); $("#auth-error").textContent = "";
  const auth = event.currentTarget;
  try {
    const user = await api(state.register ? "/api/register" : "/api/login", { method: "POST", body: JSON.stringify({ email: auth.elements.email.value, password: auth.elements.password.value }) });
    auth.reset(); await enter(user);
  } catch (error) { $("#auth-error").textContent = error.message; }
});
$("#logout").addEventListener("click", async () => {
  if (state.preview) { location.href = "/"; return; }
  try { await api("/api/logout", { method: "POST", body: "{}" }); state.items = []; state.user = null; state.admin = null; state.view = "calendar"; $("#admin-nav").classList.add("hidden"); $("#app").classList.add("hidden"); $("#auth").classList.remove("hidden"); } catch (error) { showNotice(error.message); }
});
async function freezeLoanBaselines(baselineDate = new Date()) {
  let baselineFailures = 0;
  for (const item of [...state.items]) {
    if (item.kind !== "loan") continue;
    const details = item.details || {};
    if (details.payments_made !== undefined && details.payments_made !== "" && details.first_payment_date && details.payment_day) continue;
    const baseline = loanBaseline(item, baselineDate);
    if (!baseline) continue;
    try { await save(baseline, { renderAfter: false }); }
    catch (error) {
      baselineFailures++;
      state.items = state.items.map((entry) => entry.id === item.id ? { ...item, loanBaselinePending: baseline } : entry);
    }
  }
  return baselineFailures;
}
async function enter(user) {
  state.user = user;
  showNotice("");
  let previewStorageFailure = false;
  state.items = state.preview ? sampleItems() : await api("/api/items");
  if (state.preview) {
    try { state.items = [...await previewLoans(), ...state.items.filter((item) => item.kind !== "loan")]; }
    catch (_) { previewStorageFailure = true; state.items = state.items.filter((item) => item.kind !== "loan"); }
  }
  const baselineFailures = await freezeLoanBaselines();
  try { await loadColors(); } catch (error) {
    savedColors = null;
    showNotice(`Could not load calendar colours: ${error.message}`);
  }
  if (previewStorageFailure) showNotice("Could not load preview loans from this device. Reload to retry.");
  else if (baselineFailures) showNotice(`Could not save starting progress for ${baselineFailures} loan(s). Their progress is hidden until saved; retry in Loans or reload.`);
  $("#admin-nav").classList.toggle("hidden", !user.is_admin);
  $("#account-name").textContent = user.email; $("#avatar").textContent = user.email[0].toUpperCase(); $("#top-avatar").textContent = user.email[0].toUpperCase();
  $("#today-label").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  scheduleTodayRefresh();
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden");
  render();
}
function sampleItems() {
  const now = new Date();
  const day = (offset) => dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const make = (id, kind, title, offset, details = {}) => ({ id, kind, title, date: day(offset), priority: "medium", notes: "", completed: false, details });
  return [make("1", "event", "Coffee with Anna", 0, { time: "10:00" }), make("2", "todo", "Plan the week", 0, { list: "Personal" }), make("3", "document", "Renew passport", 2), make("4", "shopping", "Pick up groceries", 3), make("5", "vehicle", "Car service", 5, { vehicle: "My car", mileage: "48000", receipts: [] }), make("6", "event", "A little time for me", -2), ...sampleBudgetItems()];
}
(async () => {
  setupColors();
  if (state.preview) { await enter({ email: "hello@leaf.app", is_admin: true }); return; }
  try { const user = await api("/api/me"); await enter(user); }
  catch (error) { $("#auth").classList.remove("hidden"); if (!error.message.includes("sign in")) $("#auth-error").textContent = error.message; }
})();
