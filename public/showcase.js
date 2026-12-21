"use strict";

function mountItemShowcase(dialog, editor, item, { parent = null, isEditorBusy = () => false } = {}) {
  const originalLabel = dialog.getAttribute("aria-labelledby");
  const editorHeading = editor.querySelector("h2, .loan-dialog-heading");
  if (editorHeading && !editorHeading.id) editorHeading.id = "showcase-editor-title";
  const editorLabel = originalLabel || editorHeading?.id;
  const panel = el("section", "showcase-panel");
  const shell = el("div", "showcase-shell");
  const heading = el("h2", "showcase-title", item.kind === "anniversary" ? anniversaryName(item) : item.title);
  heading.id = "showcase-title";
  const close = el("button", "showcase-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close details");
  close.addEventListener("click", () => dialog.close());
  const header = el("header", "showcase-header");
  const identity = el("div", "showcase-identity");
  identity.append(el("p", "showcase-kicker", parent ? `${names[item.kind] || item.kind} · ${parent.title}` : (names[item.kind] || item.kind)), heading);
  header.append(identity, close);
  panel.append(header);

  const details = item.details || {};
  const validPhoto = (value) => typeof value === "string" && recordPhotoPattern.test(value);
  if (item.kind === "anniversary" && validPhoto(details.photo)) {
    const image = document.createElement("img");
    image.className = "showcase-avatar";
    image.src = details.photo;
    image.alt = `Photo of ${anniversaryName(item)}`;
    identity.prepend(image);
  }
  const facts = el("dl", "showcase-facts");
  const addFact = (label, value) => {
    if (value === undefined || value === null || value === "") return;
    const row = el("div", "showcase-fact");
    row.append(el("dt", "", label), el("dd", "", String(value)));
    facts.append(row);
  };
  const dateLabel = item.kind === "anniversary" ? "Birthday" : item.kind === "todo" ? "Due date" : item.kind === "medication" ? "Start date" : "Date";
  if (item.kind === "anniversary" && item.title !== heading.textContent) addFact("Occasion", item.title);
  if (item.date) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? parseDate(item.date) : null;
    addFact(dateLabel, date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : item.date);
  }
  if (!["anniversary", "medication", "shopping", "loan"].includes(item.kind)) addFact("Priority", item.priority);
  const canComplete = !["anniversary", "medication", "loan", "budget"].includes(item.kind) && details.entity_type !== "record";
  if (canComplete) addFact("Status", item.completed ? "Completed" : "Not completed");
  const labels = {
    person: "Person", gift_ideas: "Gift ideas", list: "List", activity_type: "Type",
    doses_per_day: "Doses per day", end_date: "End date", recurrence: "Repeats",
    issued_date: "Issue date", expiry_date: "Expiry date", reminder_days: "Reminder days before expiry",
    vehicle: "Vehicle", make: "Brand", pet_name: "Pet name", photo: "Photo", receipts: "Photos and receipts"
  };
  const internal = new Set(["entity_type", "parent_id", "photo", "receipts", "history_locked"]);
  for (const [key, value] of Object.entries(details)) {
    if (internal.has(key) || (key === "person" && value === heading.textContent)) continue;
    if (item.kind === "document" && key === "reminder_days" && (!details.expiry_date || Number(value) === 0)) continue;
    if (value === "" || value == null) continue;
    const label = labels[key] || key.replace(/_/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
    if (typeof value === "boolean") addFact(label, value ? "Yes" : "No");
    else if (typeof value === "object") {
      if (Array.isArray(value) && !value.length) continue;
      addFact(label, Array.isArray(value) && value.every((part) => typeof part !== "object") ? value.join(", ") : JSON.stringify(value));
    } else addFact(label, value);
  }
  if (item.notes) addFact(item.kind === "todo" ? "Task details" : "Notes", item.notes);
  if (facts.childElementCount) panel.append(facts);
  if (Array.isArray(details.receipts)) {
    const gallery = el("div", "showcase-gallery");
    details.receipts.filter(validPhoto).forEach((src, index) => {
      const image = document.createElement("img");
      image.src = src;
      image.alt = `Photo ${index + 1}`;
      gallery.append(image);
    });
    if (gallery.childElementCount) panel.append(el("h3", "showcase-gallery-title", "Photos and receipts"), gallery);
  }
  const error = el("p", "error showcase-error");
  error.setAttribute("role", "alert");
  panel.append(error);
  const actions = el("div", "showcase-actions");
  const edit = el("button", "primary", "Edit");
  edit.type = "button";
  edit.autofocus = true;
  const back = el("button", "showcase-back", "← Back to details");
  back.type = "button";
  editor.prepend(back);
  const showEditor = (editing) => {
    shell.classList.toggle("showcase-editing", editing);
    panel.inert = editing;
    editor.inert = !editing;
    panel.setAttribute("aria-hidden", String(editing));
    editor.setAttribute("aria-hidden", String(!editing));
    dialog.setAttribute("aria-labelledby", editing && editorLabel ? editorLabel : heading.id);
    dialog.scrollTop = 0;
    (editing ? back : edit).focus();
  };
  edit.addEventListener("click", () => showEditor(true));
  back.addEventListener("click", () => { if (!isEditorBusy()) showEditor(false); });
  let busy = false;
  let complete;
  if (canComplete) {
    complete = el("button", "secondary", item.completed ? "Mark incomplete" : "Mark complete");
    complete.type = "button";
    complete.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      complete.disabled = edit.disabled = deleteButton.disabled = close.disabled = true;
      error.textContent = "";
      try {
        const saved = await save({ ...item, completed: !item.completed });
        item.completed = saved.completed;
        if (typeof state !== "undefined" && state.editing?.id === item.id) state.editing = saved;
        const checkbox = editor.querySelector('[name="completed"]');
        if (checkbox) checkbox.checked = item.completed;
        complete.textContent = item.completed ? "Mark incomplete" : "Mark complete";
        const status = [...facts.children].find((row) => row.firstChild.textContent === "Status");
        if (status) status.lastChild.textContent = item.completed ? "Completed" : "Not completed";
      } catch (failure) { error.textContent = failure.message; }
      finally { busy = false; complete.disabled = edit.disabled = deleteButton.disabled = close.disabled = false; }
    });
    actions.append(complete);
  }
  const deleteButton = holdButton("delete", async () => {
    if (busy) return;
    busy = true;
    deleteButton.disabled = edit.disabled = close.disabled = true;
    if (complete) complete.disabled = true;
    error.textContent = "";
    try {
      if (details.entity_type === "record" && state.items.some((entry) => entry.details?.entity_type === "activity" && entry.details.parent_id === item.id)) {
        throw new Error("Delete this record's elements first.");
      }
      await remove(item);
      dialog.close();
    } catch (failure) { error.textContent = failure.message; }
    finally {
      busy = false;
      deleteButton.disabled = edit.disabled = close.disabled = false;
      if (complete) complete.disabled = false;
    }
  }, `Delete "${item.title}"? This cannot be undone.`, "showcase-delete");
  actions.append(deleteButton, edit);
  panel.append(actions);
  editor.replaceWith(shell);
  shell.append(panel, editor);
  editor.inert = true;
  editor.setAttribute("aria-hidden", "true");
  dialog.setAttribute("aria-labelledby", heading.id);
  dialog.classList.add("has-showcase");
  const preventBusyCancel = (event) => { if (busy) event.preventDefault(); };
  dialog.addEventListener("cancel", preventBusyCancel);
  dialog.addEventListener("close", () => {
    dialog.removeEventListener("cancel", preventBusyCancel);
    editor.inert = false;
    editor.removeAttribute("aria-hidden");
    back.remove();
    shell.replaceWith(editor);
    dialog.classList.remove("has-showcase");
    if (originalLabel) dialog.setAttribute("aria-labelledby", originalLabel);
    else dialog.removeAttribute("aria-labelledby");
  }, { once: true });
}
