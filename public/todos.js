"use strict";

let todoCompletedExpanded = true;

function todoGroups(items, now = new Date()) {
  const today = dateKey(now);
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrow = dateKey(next);
  const groups = { today: [], future: new Map(), overdue: new Map(), undated: [], completed: [], tomorrow };
  items.forEach((item) => {
    if (item.completed) { groups.completed.push(item); return; }
    const value = item.date;
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || dateKey(parseDate(value)) !== value) {
      groups.undated.push(item);
    } else if (value === today) {
      groups.today.push(item);
    } else {
      const target = value > today ? groups.future : groups.overdue;
      if (!target.has(value)) target.set(value, []);
      target.get(value).push(item);
    }
  });
  if (groups.future.size && !groups.future.has(tomorrow)) groups.future.set(tomorrow, []);
  groups.future = new Map([...groups.future].sort(([a], [b]) => a.localeCompare(b)));
  groups.overdue = new Map([...groups.overdue].sort(([a], [b]) => a.localeCompare(b)));
  return groups;
}

function todoDateLabel(value) {
  return parseDate(value).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function todoConfetti(x, y) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const burst = el("div", "todo-confetti");
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = `${x}px`;
  burst.style.top = `${y}px`;
  const colours = ["#4c75dc", "#e7a948", "#dc6b82", "#69a98b"];
  for (let i = 0; i < 32; i++) {
    const piece = el("span", "todo-confetti-piece");
    const angle = Math.random() * Math.PI * 2;
    const distance = 55 + Math.random() * 105;
    piece.style.setProperty("--todo-x", `${Math.cos(angle) * distance}px`);
    piece.style.setProperty("--todo-y", `${Math.sin(angle) * distance + 36}px`);
    piece.style.setProperty("--todo-rotation", `${Math.round((Math.random() * 2 - 1) * 1080)}deg`);
    piece.style.setProperty("--todo-colour", colours[i % colours.length]);
    burst.append(piece);
  }
  document.body.append(burst);
  setTimeout(() => burst.remove(), 1700);
}

function todoRow(item, list = false) {
  const row = el("div", `todo-row ${list ? "list-entry" : "day-entry"}${item.completed ? " todo-done" : ""}`);
  row.dataset.todoId = item.id;
  const check = el("button", `todo-check${item.completed ? " checked" : ""}`, item.completed ? "✓" : "");
  check.type = "button";
  check.setAttribute("aria-label", `${item.completed ? "Mark incomplete" : "Choose to complete"} ${item.title}`);
  if (!item.completed) check.setAttribute("aria-expanded", "false");
  const content = el("button", "item-content todo-content");
  content.type = "button";
  content.append(el("strong", "", item.title));
  const description = [];
  if (item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && dateKey(parseDate(item.date)) === item.date) description.push(todoDateLabel(item.date));
  if (item.details?.list) description.push(item.details.list);
  if (item.completed) description.push("Completed");
  if (description.length) content.append(el("small", "", description.join(" · ")));
  content.setAttribute("aria-label", `Edit ${item.title}`);
  content.addEventListener("click", () => editItem(item));
  row.append(check, content);

  if (item.completed) {
    check.addEventListener("click", async (event) => {
      check.disabled = true;
      try {
        await save({ ...item, completed: false });
        if (event.detail === 0) todoRestoreFocus(item.id);
      } catch (error) {
        check.disabled = false;
        showNotice(error.message);
        if (event.detail === 0) check.focus();
      }
    });
  } else {
    const confirmButton = el("button", "todo-confirm", "Complete");
    confirmButton.type = "button";
    confirmButton.hidden = true;
    confirmButton.setAttribute("aria-label", `Confirm completion of ${item.title}`);
    check.addEventListener("click", (event) => {
      confirmButton.hidden = !confirmButton.hidden;
      check.setAttribute("aria-expanded", String(!confirmButton.hidden));
      if (!confirmButton.hidden && event.detail === 0) confirmButton.focus();
    });
    confirmButton.addEventListener("click", async (event) => {
      const rect = confirmButton.getBoundingClientRect();
      const x = event.detail && Number.isFinite(event.clientX) ? event.clientX : rect.left + rect.width / 2;
      const y = event.detail && Number.isFinite(event.clientY) ? event.clientY : rect.top + rect.height / 2;
      check.disabled = true;
      confirmButton.disabled = true;
      try {
        const saved = await save({ ...item, completed: true });
        if (saved?.completed) todoConfetti(x, y);
        if (event.detail === 0) todoRestoreFocus(item.id);
      } catch (error) {
        check.disabled = false;
        confirmButton.disabled = false;
        showNotice(error.message);
        if (event.detail === 0) confirmButton.focus();
      }
    });
    row.append(confirmButton);
  }
  return row;
}

function todoRestoreFocus(id) {
  const row = [...document.querySelectorAll(".todo-row")].find((entry) => entry.dataset.todoId === String(id));
  row?.querySelector(".todo-check")?.focus();
}

function renderTodos(items) {
  const container = document.querySelector("#list-items");
  container.replaceChildren();
  const groups = todoGroups(items);
  const section = (title, entries, empty) => {
    const group = el("section", "todo-group");
    group.append(el("h3", "todo-group-title", title));
    if (entries.length) entries.forEach((item) => group.append(todoRow(item, true)));
    else if (empty) group.append(el("p", "todo-empty", empty));
    container.append(group);
  };
  section("Today", groups.today, "Nothing due today.");
  if (groups.future.size) {
    groups.future.forEach((entries, date) => section(date === groups.tomorrow ? "Tomorrow" : todoDateLabel(date), entries, "Nothing due tomorrow."));
  } else {
    container.append(el("p", "todo-no-future", "No other to-dos."));
  }
  groups.overdue.forEach((entries, date) => section(`Overdue · ${todoDateLabel(date)}`, entries));
  if (groups.undated.length) section("No date", groups.undated);
  if (groups.completed.length) {
    const completed = el("details", "todo-group todo-completed");
    completed.open = todoCompletedExpanded;
    completed.append(el("summary", "todo-group-title", `Completed (${groups.completed.length})`));
    groups.completed.forEach((item) => completed.append(todoRow(item, true)));
    completed.addEventListener("toggle", () => { todoCompletedExpanded = completed.open; });
    container.append(completed);
  }
}

if (typeof module !== "undefined" && module.exports) module.exports = { todoGroups };
