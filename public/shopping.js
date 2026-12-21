"use strict";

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
    const board = el("section", "shopping-board");
    const header = el("div", "shopping-board-header");
    const heading = el("div");
    heading.append(el("h3", "", name), el("p", "", `${entries.filter((item) => !item.completed).length} left to pick up`));
    const add = el("button", "shopping-add", "+ Add item");
    add.type = "button";
    add.addEventListener("click", () => {
      openItem();
      form.elements.extra_list.value = name === "Shopping list" ? "" : name;
    });
    const actions = el("div", "shopping-actions");
    const clear = el("button", "shopping-clear hold-button");
    clear.type = "button";
    clear.append(el("span", "hold-fill"), el("span", "hold-label", "Hold to delete all"));
    clear.setAttribute("aria-label", `Hold to delete all items in ${name}, or activate for a confirmation prompt`);
    setupHoldToConfirm(clear, async () => {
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
    }, `Delete all ${entries.length} items in "${name}"? This cannot be undone.`);
    actions.append(add, clear);
    header.append(heading, actions);
    board.append(header);
    const list = el("ul", "shopping-items");
    entries.forEach((item) => {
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
      edit.setAttribute("aria-label", `Edit ${item.title}`);
      edit.addEventListener("click", () => openItem(item));
      row.append(toggle, edit);
      list.append(row);
    });
    board.append(list);
    boards.append(board);
  });
  container.append(boards);
}
