"use strict";

async function ensureShoppingListBeforeItemRemoval(item) {
  if (item.kind !== "shopping" || item.details?.entity_type === "list") return;
  const name = item.details?.list?.trim() || "Shopping list";
  const sameList = (entry) => entry.kind === "shopping" && (entry.details?.list?.trim() || "Shopping list") === name;
  const entries = state.items.filter(sameList);
  if (entries.some((entry) => entry.details?.entity_type === "list")
    || entries.some((entry) => entry.id !== item.id)) return;
  try {
    await save({
      kind: "shopping", title: "Shopping list", date: null,
      priority: "medium", notes: "", completed: false,
      details: { entity_type: "list", list: name }
    }, { renderAfter: false });
  } catch (error) {
    throw new Error(`Could not confirm the shopping list was preserved. Refresh before trying again. ${error.message}`);
  }
}

function openShoppingList() {
  if (document.querySelector(".shopping-list-dialog[open]")) return;
  const origin = document.activeElement;
  const dialog = el("dialog", "shopping-list-dialog");
  const editor = el("form");
  const heading = el("h2", "", "New shopping list");
  heading.id = "shopping-list-dialog-title";
  dialog.setAttribute("aria-labelledby", heading.id);
  const fields = el("fieldset", "shopping-list-fields");
  const listLabel = el("label", "", "Shopping list name");
  const listName = el("input");
  listName.type = "text";
  listName.required = true;
  listName.maxLength = 500;
  listLabel.append(listName);
  const rows = el("div", "shopping-list-rows");
  const addRow = el("button", "shopping-row-add", "+ Add item");
  addRow.type = "button";
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const actions = el("div", "dialog-actions");
  const cancel = el("button", "secondary", "Cancel");
  cancel.type = "button";
  const submit = el("button", "primary", "Save list");
  submit.type = "submit";
  let busy = false;
  let saveUncertain = false;
  let savedCount = 0;
  const entries = [];

  function appendRow() {
    const row = el("div", "shopping-list-row");
    const itemLabel = el("label", "", "Item");
    const title = el("input");
    title.type = "text";
    title.maxLength = 200;
    itemLabel.append(title);
    const quantityLabel = el("label", "", "Quantity");
    const quantity = el("input");
    quantity.type = "text";
    quantity.maxLength = 500;
    quantityLabel.append(quantity);
    const removeRow = el("button", "shopping-row-remove", "Remove");
    removeRow.type = "button";
    removeRow.setAttribute("aria-label", "Remove item row");
    const entry = { row, title, quantity };
    removeRow.addEventListener("click", () => {
      entries.splice(entries.indexOf(entry), 1);
      row.remove();
    });
    row.append(itemLabel, quantityLabel, removeRow);
    entries.push(entry);
    rows.append(row);
    return title;
  }
  addRow.addEventListener("click", () => appendRow().focus());
  cancel.addEventListener("click", () => { if (!busy) dialog.close(); });
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  editor.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || saveUncertain) return;
    error.textContent = "";
    const name = listName.value.trim();
    const bytes = (value) => new TextEncoder().encode(value).length;
    const valid = (value, limit) => bytes(value) <= limit && !value.includes("\0");
    if (!name || !valid(name, 500)) {
      error.textContent = "Enter a shopping list name of at most 500 bytes.";
      return;
    }
    if (state.items.some((item) => item.kind === "shopping" && (item.details?.list?.trim() || "Shopping list") === name)) {
      error.textContent = "A shopping list with this name already exists. Choose a different name.";
      return;
    }
    if (entries.some(({ title, quantity }) => (!title.value.trim() && quantity.value.trim()) || !valid(title.value.trim(), 200) || !valid(quantity.value.trim(), 500))) {
      error.textContent = "Enter an item name of at most 200 bytes for each row and a quantity of at most 500 bytes.";
      return;
    }
    const pending = entries.filter(({ title }) => title.value.trim());
    busy = true;
    fields.disabled = true;
    cancel.disabled = true;
    submit.disabled = true;
    let changed = false;
    let current = null;
    try {
      await save({
        kind: "shopping", title: "Shopping list", date: null,
        priority: "medium", notes: "", completed: false,
        details: { entity_type: "list", list: name }
      }, { renderAfter: false });
      changed = true;
      listName.readOnly = true;
      while (pending.length) {
        const entry = pending[0];
        current = entry;
        await save({
          kind: "shopping", title: entry.title.value.trim(), date: null,
          priority: "medium", notes: "", completed: false,
          details: { list: name, quantity: entry.quantity.value.trim() }
        }, { renderAfter: false });
        pending.shift();
        entries.splice(entries.indexOf(entry), 1);
        entry.row.remove();
        savedCount++;
        changed = true;
        listName.readOnly = true;
      }
      dialog.close();
    } catch (err) {
      saveUncertain = true;
      const uncertain = current ? `"${current.title.value.trim()}"` : "the list";
      error.textContent = `${savedCount} item(s) confirmed saved. Could not confirm whether ${uncertain} was saved. Later items were not sent. Copy the remaining entries, then close and refresh to check before adding them. ${err.message}`;
    } finally {
      if (changed) render();
      busy = false;
      fields.disabled = false;
      cancel.disabled = false;
      submit.disabled = saveUncertain;
    }
  });
  appendRow();
  fields.append(listLabel, el("p", "shopping-list-hint", "Items are optional; add them now or later."), rows, addRow);
  actions.append(el("span"), cancel, submit);
  editor.append(heading, fields, error, actions);
  dialog.append(editor);
  document.body.append(dialog);
  showAppDialog(dialog);
  animateFromOrigin(dialog, origin);
}

function renderShopping(items) {
  const container = $("#list-items");
  container.replaceChildren();
  const groups = new Map();
  items.forEach((item) => {
    const list = item.details.list?.trim() || "Shopping list";
    if (!groups.has(list)) groups.set(list, []);
    groups.get(list).push(item);
  });
  if (!groups.size) {
    container.append(el("p", "empty", "Your shopping list is empty."));
    return;
  }
  const boards = el("div", "shopping-boards");
  groups.forEach((entries, name) => {
    const items = entries.filter((item) => item.details?.entity_type !== "list");
    const board = el("section", "shopping-board");
    const header = el("div", "shopping-board-header");
    const heading = el("div");
    heading.append(el("h3", "", name), el("p", "", `${items.filter((item) => !item.completed).length} left to pick up`));
    const add = el("button", "shopping-add", "+ Add item");
    add.type = "button";
    add.addEventListener("click", () => {
      openItem();
      form.elements.kind.value = "shopping";
      updateItemLabels();
      renderExtras("shopping");
      form.elements.extra_list.value = name === "Shopping list" ? "" : name;
    });
    const actions = el("div", "shopping-actions");
    const clear = holdButton(items.length ? "delete all" : "delete list", async () => {
      clear.disabled = true;
      try {
        const ids = entries.map((item) => item.id);
        const deleted = state.preview ? ids : await api("/api/shopping/delete", {
          method: "POST", body: JSON.stringify({ ids, list: name })
        });
        const removed = new Set(deleted);
        state.items = state.items.filter((item) => !removed.has(item.id));
        render();
        if (deleted.length !== ids.length) showNotice("Some items had already changed or were removed. Refresh to see the latest list.");
      } catch (error) {
        clear.disabled = false;
        showNotice(error.message);
      }
    }, `Delete "${name}" and its ${items.length} items? This cannot be undone.`, "shopping-clear");
    clear.setAttribute("aria-label", `Hold to delete ${name} and its items, or activate for a confirmation prompt`);
    actions.append(add, clear);
    header.append(heading, actions);
    board.append(header);
    const list = el("ul", "shopping-items");
    items.forEach((item) => {
      const row = el("li", `shopping-line${item.completed ? " crossed" : ""}`);
      const toggle = el("button", "shopping-toggle", item.completed ? "✓" : "");
      toggle.type = "button";
      toggle.setAttribute("aria-label", `${item.completed ? "Uncheck" : "Cross off"} ${item.title}`);
      toggle.addEventListener("click", async () => {
        toggle.disabled = true;
        try { await save({ ...item, completed: !item.completed }); } catch (error) { toggle.disabled = false; showNotice(error.message); }
      });
      const edit = el("button", "shopping-edit");
      edit.type = "button";
      edit.append(el("span", "shopping-name", item.title));
      if (item.details.quantity) edit.append(el("small", "", item.details.quantity));
      edit.setAttribute("aria-label", `View ${item.title}`);
      edit.addEventListener("click", () => openItem(item));
      row.append(toggle, edit);
      list.append(row);
    });
    board.append(list);
    boards.append(board);
  });
  container.append(boards);
}
