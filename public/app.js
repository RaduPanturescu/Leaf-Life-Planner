"use strict";

const $ = (selector) => document.querySelector(selector);
const names = { calendar: "Overview", event: "Event", todo: "To-do lists", shopping: "Shopping", anniversary: "Anniversaries", document: "Documents", vehicle: "Vehicles", medication: "Medication", pet: "Pets", budget: "Budget", loan: "Loans & mortgage", admin: "Admin" };
const state = { items: [], view: "calendar", month: new Date(), selected: dateKey(new Date()), editing: null, receipts: [], register: false, preview: new URLSearchParams(location.search).has("preview"), user: null, admin: null };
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
function payload(item) {
  const { kind, title, date, priority, notes, completed, details } = item;
  return { kind, title, date: date || null, priority, notes, completed, details };
}
async function save(item) {
  let saved = item;
  if (state.preview) {
    if (!item.id) item.id = crypto.randomUUID();
    state.items = [item, ...state.items.filter((entry) => entry.id !== item.id)];
  } else {
    saved = await api(item.id ? `/api/items/${encodeURIComponent(item.id)}` : "/api/items", {
      method: item.id ? "PUT" : "POST", body: JSON.stringify(payload(item))
    });
    state.items = [saved, ...state.items.filter((entry) => entry.id !== saved.id)];
  }
  render();
  return saved;
}
async function remove(item) {
  if (state.preview && item.details?.entity_type === "record" && state.items.some((entry) => entry.details?.parent_id === item.id)) {
    throw new Error("Remove linked activities before deleting this record.");
  }
  if (!state.preview) await api(`/api/items/${encodeURIComponent(item.id)}`, { method: "DELETE" });
  state.items = state.items.filter((entry) => entry.id !== item.id);
  render();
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
function itemRow(item, list = false) {
  const row = el("div", list ? "list-entry" : "day-entry");
  const check = el("button", `check${item.completed ? " checked" : ""}`, item.completed ? "✓" : "");
  check.type = "button";
  check.setAttribute("aria-label", item.completed ? "Mark incomplete" : "Mark complete");
  check.addEventListener("click", async () => {
    try { await save({ ...item, completed: !item.completed }); } catch (error) { showNotice(error.message); }
  });
  const content = el("button", "item-content");
  content.type = "button";
  content.append(el("strong", "", item.title), el("small", "", itemDescription(item)));
  content.addEventListener("click", () => editItem(item));
  if (item.kind !== "anniversary" && !item.details?.budget_type) row.append(check);
  else if (!list) row.append(el("span", "day-check-spacer"));
  row.append(content);
  if (list || item.date) row.append(el("span", `priority ${item.priority}`, `${item.priority} priority`));
  return row;
}
function editItem(item) {
  if (item.kind === "anniversary") { openAnniversary(item); return; }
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
  if (!entry.derived) return entry.item.kind === "todo" ? todoRow(entry.item) : itemRow(entry.item);
  const row = el("div", "day-entry");
  const content = el("button", "item-content");
  content.type = "button";
  content.append(el("strong", "", entry.title), el("small", "", `Document · ${parseDate(entry.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`));
  content.addEventListener("click", () => editItem(entry.item));
  row.append(el("span", "day-check-spacer"), content, el("span", `priority ${entry.item.priority}`, `${entry.item.priority} priority`));
  return row;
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
    const items = calendarEntries(state.items, key);
    items.slice(0, 3).forEach(({ item, title, derived }) => {
      const { priority, imminent } = priorityAppearance(item, key);
      const entry = el("button", `calendar-entry ${item.kind} priority-${priority}${imminent ? " imminent" : ""}${item.completed ? " done" : ""}`);
      entry.append(el("span", "priority-mark", priority === "high" ? "!!" : priority === "medium" ? "!" : "·"), document.createTextNode(title));
      entry.setAttribute("aria-label", `${title}, ${priority} priority${imminent ? ", due soon or overdue" : ""}`);
      entry.type = "button"; entry.draggable = !derived;
      entry.addEventListener("click", (event) => { event.stopPropagation(); editItem(item); });
      if (!derived) entry.addEventListener("dragstart", (event) => event.dataTransfer.setData("text/plain", item.id));
      cell.append(entry);
    });
    if (items.length > 3) cell.append(el("span", "more-items", `+ ${items.length - 3} more`));
    const select = () => {
      state.selected = key; renderCalendar(); renderDay();
      revealDay($("#day-items"));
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
  const selected = parseDate(state.selected);
  $("#day-title").textContent = state.selected === dateKey(new Date()) ? "Today" : selected.toLocaleDateString("en-GB", { weekday: "long" });
  $("#day-subtitle").textContent = selected.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const items = calendarEntries(state.items, state.selected);
  const container = $("#day-items");
  const tasks = items.filter((entry) => entry.item.kind === "todo");
  const plans = items.filter((entry) => entry.item.kind !== "todo");
  const section = (title, entries, empty) => {
    const group = el("section", "day-section");
    const heading = el("h4", "day-section-title", title);
    group.append(heading);
    if (entries.length) entries.forEach((entry) => group.append(calendarRow(entry)));
    else group.append(el("p", "day-section-empty", empty));
    return group;
  };
  container.replaceChildren(
    section("Tasks", tasks, "No tasks for this day."),
    section("Events", plans, "No events for this day.")
  );
}
function renderList() {
  const items = state.items.filter((item) => item.kind === state.view);
  $("#list-title").textContent = names[state.view];
  $(".list-header").classList.toggle("hidden", state.view === "loan");
  $("#add-button .magnetic-label").textContent = recordKinds.includes(state.view)
    ? `+ Add ${state.view === "vehicle" ? "vehicle" : state.view === "pet" ? "pet" : "document"}`
    : state.view === "loan" ? "+ Add property or loan"
    : "+ Add new";
  $("#list-count").textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
  if (recordKinds.includes(state.view)) renderRecords(state.view);
  else if (state.view === "shopping") renderShopping(items);
  else if (state.view === "anniversary") renderAnniversaries(items);
  else if (state.view === "todo") renderTodos(items);
  else if (state.view === "budget") renderBudget();
  else if (state.view === "loan") renderLoans(items);
  else $("#list-items").replaceChildren(...(items.length ? items.map((item) => itemRow(item, true)) : [el("p", "empty", "No items yet.")]));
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
  });
  container.append(settings, accounts);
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
  const overview = state.view === "calendar";
  const admin = state.view === "admin";
  if (overview) $("#add-button .magnetic-label").textContent = "+ Add new";
  $("#overview").classList.toggle("hidden", !overview);
  $("#list-view").classList.toggle("hidden", overview || admin);
  $("#admin-view").classList.toggle("hidden", !admin);
  $("#add-button").classList.toggle("hidden", admin);
  $("#breadcrumb").textContent = names[state.view];
  $("#heading-title").textContent = overview ? "Overview" : names[state.view];
  $("#heading-subtitle").textContent = overview ? "Your plans, all in one place." : (admin ? "Manage registration and account access." : "Keep everything organised in one place.");
  $("#heading-subtitle").classList.toggle("hidden", state.view === "loan");
  document.querySelectorAll(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === state.view));
  if (admin) { renderAdmin(); return; }
  if (!overview) { renderList(); return; }
  const monthPrefix = dateKey(new Date(state.month.getFullYear(), state.month.getMonth(), 1)).slice(0, 7);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  $("#stat-month").textContent = state.items.filter((item) => {
    const days = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 0).getDate();
    return Array.from({ length: days }, (_, index) => `${monthPrefix}-${String(index + 1).padStart(2, "0")}`).some((day) => calendarEntries([item], day).length);
  }).length;
  $("#stat-todo").textContent = state.items.filter((i) => i.kind === "todo" && !i.completed).length;
  $("#stat-upcoming").textContent = state.items.filter((item) => !item.completed && Array.from({ length: 8 }, (_, index) => {
    const day = new Date(today); day.setDate(day.getDate() + index); return calendarEntries([item], dateKey(day)).length > 0;
  }).some(Boolean)).length;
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
  if (kind === "event") { add("Start time", "time", "time"); add("Location", "location"); }
  if (kind === "anniversary") { add("Person or people", "person"); box.append(el("p", "full muted", "Repeats every year. February 29 falls on February 28 in non-leap years.")); }
  if (kind === "todo") add("List name", "list");
  if (kind === "shopping") { add("List name", "list"); add("Quantity", "quantity"); }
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
  state.receipts = [...(item?.details.receipts || [])];
  form.elements.title.value = item?.title || "";
  form.elements.kind.value = item?.kind || (state.view === "calendar" ? "event" : state.view);
  form.elements.date.value = item?.date || date || "";
  form.elements.priority.value = item?.priority || "medium";
  form.elements.notes.value = item?.notes || "";
  $("#delete-button").classList.toggle("hidden", !item);
  updateItemLabels();
  renderExtras(form.elements.kind.value, item?.details);
  $("#item-dialog").showModal();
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
    budget: ["transaction", "Description", "Date"],
    loan: ["loan or mortgage", "Name", "Date"]
  };
  const [name, title, date] = labels[kind];
  $("#dialog-title").textContent = `${state.editing ? "Edit" : "Add"} ${name}`;
  form.elements.title.parentElement.firstChild.textContent = title;
  form.elements.date.parentElement.firstChild.textContent = date;
  form.elements.date.required = kind === "anniversary";
  form.elements.priority.parentElement.hidden = ["anniversary", "budget", "loan"].includes(kind);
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
  const details = {};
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
  button.classList.add("is-loading");
  $("#save-status").textContent = "Saving item.";
  try {
    await save(item);
    button.classList.remove("is-loading");
    button.classList.add("is-success");
    $("#save-status").textContent = state.preview ? "Saved in preview only." : "Item saved.";
    await new Promise((resolve) => setTimeout(resolve, 600));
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
    button.classList.remove("is-loading", "is-success");
  }
});
setupHoldToConfirm($("#delete-button"), async () => {
  if (!state.editing || $("#delete-button").disabled) return;
  const button = $("#delete-button");
  button.disabled = true;
  try { await remove(state.editing); $("#item-dialog").close(); } catch (error) { $("#form-error").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#close-dialog").addEventListener("click", () => $("#item-dialog").close());
$("#cancel-dialog").addEventListener("click", () => $("#item-dialog").close());
$("#item-dialog").addEventListener("cancel", (event) => { if (itemBusy) event.preventDefault(); });
$("#add-button").addEventListener("click", () => {
  if (recordKinds.includes(state.view)) openRecord(state.view);
  else if (state.view === "anniversary") openAnniversary();
  else if (state.view === "budget") openBudgetTransaction();
  else if (state.view === "loan") openLoanEditor();
  else openItem();
});
$("#add-day").addEventListener("click", () => openItem(null, state.selected));
$("#prev-month").addEventListener("click", () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1); render(); });
$("#next-month").addEventListener("click", () => { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1); render(); });
$("#today-button").addEventListener("click", () => { state.month = new Date(); state.selected = dateKey(new Date()); render(); });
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
async function enter(user) {
  state.user = user;
  showNotice("");
  state.items = state.preview ? sampleItems() : await api("/api/items");
  try { await loadColors(); } catch (error) {
    savedColors = null;
    showNotice(`Could not load calendar colours: ${error.message}`);
  }
  $("#admin-nav").classList.toggle("hidden", !user.is_admin);
  $("#account-name").textContent = user.email; $("#avatar").textContent = user.email[0].toUpperCase(); $("#top-avatar").textContent = user.email[0].toUpperCase();
  $("#today-label").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  $("#auth").classList.add("hidden"); $("#app").classList.remove("hidden");
  if (state.preview) showNotice("Preview only: changes are not saved. Connect a database to use your own account.");
  render();
}
function sampleItems() {
  const now = new Date();
  const day = (offset) => dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const make = (id, kind, title, offset, details = {}) => ({ id, kind, title, date: day(offset), priority: "medium", notes: "", completed: false, details });
  return [make("1", "event", "Coffee with Anna", 0, { time: "10:00" }), make("2", "todo", "Plan the week", 0, { list: "Personal" }), make("3", "document", "Renew passport", 2), make("4", "shopping", "Pick up groceries", 3), make("5", "vehicle", "Car service", 5, { vehicle: "My car", mileage: "48000", receipts: [] }), make("6", "event", "A little time for me", -2)];
}
(async () => {
  setupColors();
  if (state.preview) { await enter({ email: "hello@leaf.app", is_admin: true }); return; }
  try { const user = await api("/api/me"); await enter(user); }
  catch (error) { $("#auth").classList.remove("hidden"); if (!error.message.includes("sign in")) $("#auth-error").textContent = error.message; }
})();
