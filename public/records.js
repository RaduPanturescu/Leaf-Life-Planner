"use strict";

const recordFields = {
  vehicle: [
    ["Vehicle name", "vehicle", "text", true], ["Brand", "make"], ["Model", "model"],
    ["Registration", "registration"], ["Year", "year"], ["Mileage (km)", "mileage", "number"]
  ],
  pet: [
    ["Pet name", "pet_name", "text", true], ["Breed", "breed"], ["Color", "color"],
    ["Birthday", "birthday", "date"]
  ],
  document: [
    ["Document name", null, "text", true], ["Document type", "document_type"],
    ["Reference", "reference"], ["Issue date", "issued_date", "date"],
    ["Expiry date", "expiry_date", "date"], ["Reminder days before expiry (0 = none)", "reminder_days", "number"]
  ]
};
const recordExpanded = new Set();
const recordPastExpanded = new Set();
const recordNames = { vehicle: "car", pet: "pet", document: "document" };
const recordPhotoPattern = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const recordPhotoLimit = 3 * 1024 * 1024;
let recordDialogBusy = false;

function recordButton(label, action, className = "secondary") {
  const button = el("button", className, label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function recordGallery(photos, label) {
  const valid = photos.filter((photo) => typeof photo.src === "string" && recordPhotoPattern.test(photo.src));
  if (!valid.length) return null;
  const section = el("section", "records-gallery");
  section.append(el("h4", "", label));
  const grid = el("div", "records-gallery-grid");
  valid.forEach((photo) => {
    const figure = el("figure", "records-photo");
    const image = document.createElement("img");
    image.src = photo.src;
    image.alt = photo.label;
    image.loading = "lazy";
    figure.append(image, el("figcaption", "", photo.label));
    grid.append(figure);
  });
  section.append(grid);
  return section;
}

function recordActivityRow(parent, activity) {
  const row = el("div", "records-activity");
  const info = el("div", "records-activity-info");
  info.append(el("strong", "", activity.title));
  const parts = [activity.date || "No date", activity.details.activity_type || "other", activity.priority || "medium"];
  if (activity.completed) parts.push("Completed");
  info.append(el("p", "records-muted", parts.join(" · ")));
  if (activity.notes) info.append(el("p", "records-notes", activity.notes));
  row.append(info, recordButton("View element", () => openRecordActivity(parent, activity)));
  return row;
}

function renderRecords(kind) {
  const container = document.querySelector("#list-items");
  const count = document.querySelector("#list-count");
  if (!container || !count || !recordFields[kind]) return;
  const items = state.items.filter((item) => item.kind === kind);
  const parents = items.filter((item) => item.details && item.details.entity_type === "record");
  const parentIds = new Set(parents.map((item) => item.id));
  const unclassified = items.filter((item) => !item.details || item.details.entity_type !== "record" &&
    (item.details.entity_type !== "activity" || !parentIds.has(item.details.parent_id)));
  count.textContent = `${parents.length} ${parents.length === 1 ? "record" : "records"}`;
  container.replaceChildren();
  const motionRows = [];
  if (!parents.length && !unclassified.length) container.append(el("p", "empty", "No records yet."));
  const today = dateKey(new Date());
  parents.forEach((parent) => {
    const children = items.filter((item) => item.details && item.details.entity_type === "activity" && item.details.parent_id === parent.id);
    const card = el("details", "records-card");
    const activityRows = [];
    const pastIds = [];
    const activityScope = `record:${parent.id}:activities`;
    const animateActivities = () => {
      if (typeof animateFeedRows === "function") animateFeedRows(activityScope, activityRows);
    };
    card.open = recordExpanded.has(parent.id);
    card.addEventListener("toggle", () => {
      const wasOpen = recordExpanded.has(parent.id);
      if (card.open) recordExpanded.add(parent.id); else recordExpanded.delete(parent.id);
      if (card.open) {
        if (!wasOpen && typeof resetFeedMotion === "function") resetFeedMotion(activityScope);
        animateActivities();
      }
    });
    const summary = el("summary", "records-summary");
    summary.append(el("strong", "", parent.title), el("span", "records-muted", `${children.length} ${children.length === 1 ? "element" : "elements"}`));
    card.append(summary);
    const body = el("div", "records-body");
    const facts = el("dl", "records-facts");
    recordFields[kind].forEach(([label, key]) => {
      if (kind === "document" && key === "reminder_days") return;
      const value = key && parent.details[key];
      if (value) {
        const fact = el("div", "");
        fact.append(el("dt", "", label), el("dd", "", value));
        facts.append(fact);
      }
    });
    if (kind === "pet") {
      [["Neutered", "neutered"], ["Chipped", "chipped"]].forEach(([label, key]) => {
        if (typeof parent.details[key] !== "boolean") return;
        const fact = el("div", "");
        fact.append(el("dt", "", label), el("dd", "", parent.details[key] ? "Yes" : "No"));
        facts.append(fact);
      });
    }
    if (facts.childElementCount) body.append(facts);
    if (parent.notes) body.append(el("p", "records-notes", parent.notes));
    const actions = el("div", "records-actions");
    actions.append(recordButton(`View ${recordNames[kind]} info`, () => openRecord(kind, parent)), recordButton(`Add element to ${recordNames[kind]}`, () => openRecordActivity(parent)));
    body.append(actions);
    const upcoming = children.filter((item) => !item.completed && (!item.date || item.date >= today));
    const past = children.filter((item) => item.completed || (item.date && item.date < today));
    upcoming.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    past.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    body.append(el("h3", "", "Upcoming"));
    if (upcoming.length) upcoming.forEach((item) => {
      const row = recordActivityRow(parent, item);
      body.append(row);
      activityRows.push([row, item.id]);
    });
    else body.append(el("p", "records-muted", "No upcoming elements."));
    const pastBox = el("details", "records-past");
    pastBox.open = recordPastExpanded.has(parent.id);
    pastBox.addEventListener("toggle", () => {
      const wasOpen = recordPastExpanded.has(parent.id);
      if (pastBox.open) recordPastExpanded.add(parent.id); else recordPastExpanded.delete(parent.id);
      if (pastBox.open && card.open) {
        if (!wasOpen && typeof resetFeedMotion === "function") resetFeedMotion(activityScope, pastIds);
        animateActivities();
      }
    });
    pastBox.append(el("summary", "", `Past and completed (${past.length})`));
    if (past.length) past.forEach((item) => {
      const row = recordActivityRow(parent, item);
      pastBox.append(row);
      activityRows.push([row, item.id]);
      pastIds.push(item.id);
    });
    else pastBox.append(el("p", "records-muted", "No past or completed elements."));
    body.append(pastBox);
    const photos = [];
    if (kind === "document" && Array.isArray(parent.details.receipts)) {
      parent.details.receipts.forEach((src, index) => photos.push({ src, label: `Document photo ${index + 1}` }));
    }
    children.forEach((item) => {
      if (Array.isArray(item.details.receipts)) item.details.receipts.forEach((src, index) => photos.push({ src, label: `${item.title} — photo ${index + 1}` }));
    });
    const gallery = recordGallery(photos, "Photos and receipts");
    if (gallery) body.append(gallery);
    card.append(body);
    container.append(card);
    motionRows.push([card, parent.id]);
    if (card.open) animateActivities();
  });
  if (unclassified.length) {
    const section = el("section", "records-legacy");
    section.append(el("h3", "", "Unclassified items"));
    unclassified.forEach((item) => {
      const row = el("div", "records-activity");
      row.append(el("strong", "", item.title));
      if (!item.details || !item.details.entity_type) row.append(recordButton("View item", () => openItem(item.details ? item : { ...item, details: {} })));
      else row.append(el("span", "records-muted", "Parent record unavailable"));
      section.append(row);
      motionRows.push([row, item.id]);
    });
    container.append(section);
  }
  if (typeof animateFeedRows === "function") animateFeedRows(`list:${kind}`, motionRows);
}

function recordInput(formGrid, labelText, name, type, value, required = false) {
  const label = el("label", "", labelText);
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  input.name = name;
  input.value = value || "";
  input.required = required;
  if (type === "text") input.maxLength = name === "name" ? 200 : 500;
  if (type === "textarea") { input.maxLength = 20000; input.rows = 3; }
  if (name === "mileage") { input.min = "0"; input.max = "100000000"; input.step = "1"; }
  if (name === "reminder_days") { input.min = "0"; input.max = "3650"; input.step = "1"; }
  label.append(input);
  formGrid.append(label);
  return input;
}

function recordSelect(grid, labelText, name, value, choices) {
  const label = el("label", "", labelText);
  const select = document.createElement("select");
  select.name = name;
  choices.forEach(([key, text]) => {
    const option = el("option", "", text);
    option.value = key;
    select.append(option);
  });
  select.value = value;
  label.append(select);
  grid.append(label);
  return select;
}

function openRecord(kind, record = null) {
  if (!recordFields[kind]) return;
  recordEditor(kind, record, null);
}

function openRecordActivity(parent, activity = null) {
  if (!parent || !parent.id || !recordFields[parent.kind]) {
    showNotice("The parent record is unavailable.");
    return;
  }
  recordExpanded.add(parent.id);
  recordEditor(parent.kind, activity, parent);
}

function recordEditor(kind, item, parent) {
  if (recordDialogBusy || document.querySelector(".records-dialog[open]")) return;
  const isActivity = !!parent;
  const details = item && item.details ? item.details : {};
  let photos = Array.isArray(details.receipts) ? details.receipts.slice() : [];
  const dialog = el("dialog", "records-dialog");
  const form = document.createElement("form");
  const recordName = recordNames[kind];
  const title = el("h2", "", isActivity
    ? `${item ? "Edit element of" : "Add element to"} ${parent.title}`
    : item ? `Edit ${recordName} info` : `Add ${recordName}`);
  title.id = "records-dialog-title";
  dialog.setAttribute("aria-labelledby", title.id);
  form.append(title);
  const fieldset = document.createElement("fieldset");
  fieldset.className = "records-fieldset";
  const grid = el("div", "records-form-grid");
  if (isActivity) {
    recordInput(grid, "Element name", "name", "text", item && item.title, true);
    const choices = kind === "vehicle"
      ? [["maintenance", "Maintenance"], ["repair", "Repair"], ["receipt", "Receipt"], ["reminder", "Reminder"], ["appointment", "Appointment"], ["other", "Other"]]
      : [["appointment", "Appointment"], ["reminder", "Reminder"], ["receipt", "Receipt"], ["other", "Other"]];
    if (details.activity_type && !choices.some(([key]) => key === details.activity_type)) choices.push([details.activity_type, details.activity_type]);
    const type = recordSelect(grid, "Type", "activity_type", details.activity_type || "other", choices);
    recordInput(grid, "Date", "date", "date", item && item.date);
    const priority = recordSelect(grid, "Priority", "priority", item && item.priority || "medium", [["low", "Low"], ["medium", "Medium"], ["high", "High"]]);
    const updatePriority = () => { priority.closest("label").hidden = type.value === "receipt"; };
    type.addEventListener("change", updatePriority);
    updatePriority();
    recordInput(grid, "Notes", "notes", "textarea", item && item.notes);
    const completedLabel = el("label", "records-checkbox", "Completed");
    const completed = document.createElement("input");
    completed.type = "checkbox"; completed.name = "completed"; completed.checked = !!(item && item.completed);
    completedLabel.prepend(completed); grid.append(completedLabel);
  } else {
    recordFields[kind].forEach(([label, key, type, required]) => {
      const name = key || "name";
      let value = key ? details[key] : item && item.title;
      if (key === "reminder_days" && value === undefined) value = "30";
      if ((key === "vehicle" || key === "pet_name") && !value && item) value = item.title;
      recordInput(grid, label, name, type || "text", value, required);
    });
    if (kind === "document") {
      const priority = recordSelect(grid, "Expiry priority", "priority", item && item.priority || "medium", [["low", "Low"], ["medium", "Medium"], ["high", "High"]]);
      const expiry = grid.querySelector('[name="expiry_date"]');
      const updatePriority = () => { priority.closest("label").hidden = !expiry.value; };
      expiry.addEventListener("input", updatePriority);
      updatePriority();
    }
    if (kind === "document" && item) recordInput(grid, "Notes", "notes", "textarea", item.notes);
    if (kind === "pet") {
      const checks = el("div", "records-pet-checks");
      [["Neutered", "neutered"], ["Chipped", "chipped"]].forEach(([label, name]) => {
        const wrapper = el("label", "records-checkbox", label);
        const input = document.createElement("input");
        input.type = "checkbox"; input.name = name; input.checked = details[name] === true;
        wrapper.prepend(input); checks.append(wrapper);
      });
      grid.append(checks);
    }
  }
  fieldset.append(grid);
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const status = el("p", "records-muted");
  status.setAttribute("role", "status");
  if (isActivity || kind === "document") {
    const photoLabel = el("label", "records-upload", "Photos (PNG, JPEG or WebP; up to 20, 3 MiB total)");
    const input = document.createElement("input");
    input.type = "file"; input.accept = "image/png,image/jpeg,image/webp"; input.multiple = true;
    photoLabel.append(input);
    fieldset.append(photoLabel);
    const preview = el("div", "records-gallery-grid");
    fieldset.append(preview);
    const renderPhotos = () => {
      preview.replaceChildren();
      photos.forEach((src, index) => {
        const figure = el("figure", "records-photo");
        if (typeof src === "string" && recordPhotoPattern.test(src)) {
          const image = document.createElement("img"); image.src = src; image.alt = `Photo ${index + 1}`;
          figure.append(image);
        } else {
          figure.append(el("span", "", "Invalid photo"));
        }
        figure.append(recordButton(`Remove photo ${index + 1}`, () => { photos.splice(index, 1); renderPhotos(); }));
        preview.append(figure);
      });
    };
    renderPhotos();
    input.addEventListener("change", async () => {
      const files = Array.from(input.files);
      if (!files.length || recordDialogBusy) return;
      error.textContent = "";
      try {
        if (files.some((file) => !["image/png", "image/jpeg", "image/webp"].includes(file.type))) throw new Error("Choose PNG, JPEG or WebP images.");
        if (photos.length + files.length > 20) throw new Error("Choose at most 20 photos.");
        if (photos.reduce((sum, src) => sum + src.length, 0) + files.reduce((sum, file) => sum + 4 * Math.ceil(file.size / 3) + `data:${file.type};base64,`.length, 0) > recordPhotoLimit) throw new Error("Photos must total at most 3 MiB as data URLs.");
        setBusy(true, "Reading photos…");
        const added = await Promise.all(files.map((file) => new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("Could not read a photo."));
          reader.onabort = () => reject(new Error("Photo reading was cancelled."));
          reader.readAsDataURL(file);
        })));
        if (added.some((src) => typeof src !== "string" || !recordPhotoPattern.test(src))) throw new Error("Could not read a valid photo.");
        if ([...photos, ...added].reduce((sum, src) => sum + src.length, 0) > recordPhotoLimit) throw new Error("Photos must total at most 3 MiB as data URLs.");
        photos.push(...added); renderPhotos();
      } catch (err) { error.textContent = err.message || "Could not add photos."; }
      finally { input.value = ""; setBusy(false); }
    });
  }
  form.append(fieldset, error, status);
  const actions = el("div", "records-dialog-actions");
  const cancel = recordButton("Cancel", () => dialog.close());
  const submit = el("button", "primary", "Save");
  submit.type = "submit";
  let deleteButton;
  if (item) {
    deleteButton = holdButton(isActivity ? "delete element" : `delete ${recordName}`, async () => {
      if (recordDialogBusy) return;
      if (!isActivity && state.items.some((entry) => entry.details && entry.details.entity_type === "activity" && entry.details.parent_id === item.id)) {
        error.textContent = `Delete this ${recordName}'s elements first.`;
        return;
      }
      error.textContent = "";
      setBusy(true, "Deleting…");
      try { await remove(item); dialog.close(); }
      catch (err) { error.textContent = err.message || "Could not delete the item."; }
      finally { setBusy(false); }
    }, `Delete "${item.title}"? This cannot be undone.`, "records-delete");
    actions.append(deleteButton);
  }
  actions.append(cancel, submit);
  form.append(actions); dialog.append(form); document.body.append(dialog);
  function setBusy(busy, message = "") {
    recordDialogBusy = busy;
    fieldset.disabled = busy; cancel.disabled = busy; submit.disabled = busy;
    if (deleteButton) deleteButton.disabled = busy;
    status.textContent = message;
    form.setAttribute("aria-busy", String(busy));
  }
  dialog.addEventListener("cancel", (event) => { if (recordDialogBusy) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (recordDialogBusy) return;
    error.textContent = "";
    const data = new FormData(form);
    const nameKey = kind === "vehicle" ? "vehicle" : kind === "pet" ? "pet_name" : "name";
    const titleValue = String(data.get(isActivity ? "name" : nameKey) || "").trim();
    if (!titleValue) { error.textContent = "Please enter a name."; return; }
    if (new TextEncoder().encode(titleValue).length > 200) { error.textContent = "Name must be at most 200 bytes."; return; }
    if (photos.some((src) => typeof src !== "string" || !recordPhotoPattern.test(src)) || photos.length > 20 || photos.reduce((sum, src) => sum + src.length, 0) > recordPhotoLimit) {
      error.textContent = "Remove invalid or excess photos before saving."; return;
    }
    const updatedDetails = { ...details, entity_type: isActivity ? "activity" : "record" };
    if (isActivity) {
      updatedDetails.parent_id = parent.id;
      updatedDetails.activity_type = data.get("activity_type");
      updatedDetails.receipts = photos;
    } else {
      recordFields[kind].forEach(([, key]) => { if (key) updatedDetails[key] = String(data.get(key) || "").trim(); });
      if (kind === "pet") {
        updatedDetails.neutered = data.has("neutered");
        updatedDetails.chipped = data.has("chipped");
      }
      if (kind === "document") updatedDetails.receipts = photos;
    }
    const updated = {
      ...(item || {}), kind, title: titleValue, date: isActivity ? data.get("date") : null,
      priority: data.get("priority") || item?.priority || "medium",
      notes: data.has("notes") ? String(data.get("notes")) : (item?.notes || ""),
      completed: isActivity ? data.has("completed") : !!(item && item.completed), details: updatedDetails
    };
    setBusy(true, "Saving…");
    try {
      const saved = await save(updated);
      if (!isActivity) {
        recordExpanded.add(saved.id);
        render();
      }
      dialog.close();
    }
    catch (err) { error.textContent = err.message || "Could not save the item."; }
    finally { setBusy(false); }
  });
  if (item) mountItemShowcase(dialog, form, item, { parent, isEditorBusy: () => recordDialogBusy });
  showAppDialog(dialog);
}
