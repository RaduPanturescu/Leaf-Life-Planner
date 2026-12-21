"use strict";

function medicationValidDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  if (!year || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}

function openMedication(item = null) {
  if (document.querySelector(".medication-dialog[open]")) return;
  const dialog = el("dialog", "medication-dialog records-dialog");
  const form = document.createElement("form");
  const title = el("h2", "", item ? "Edit medication" : "Add medication");
  title.id = "medication-dialog-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const grid = el("div", "records-form-grid");
  const name = recordInput(grid, "Medication name", "name", "text", item?.title, true);
  name.placeholder = "Paracetamol";
  recordInput(grid, "Start date", "start_date", "date", item?.date, true);
  const endDate = item?.details?.recurrence === "daily" ? item.details.end_date : item?.date;
  const end = recordInput(grid, "End date (optional)", "end_date", "date", endDate);
  end.parentElement.classList.add("medication-end-date");
  grid.append(el("p", "records-muted full", "Leave the end date empty for ongoing daily reminders."));
  const doses = recordInput(grid, "Doses per day", "doses_per_day", "number", item?.details?.doses_per_day);
  doses.min = "1"; doses.max = "100"; doses.step = "1";
  recordInput(grid, "Dosage", "dosage", "text", item?.details?.dosage);
  recordInput(grid, "Additional information", "notes", "textarea", item?.notes);
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const actions = el("div", "records-dialog-actions");
  const cancel = recordButton("Cancel", () => dialog.close());
  const submit = el("button", "primary", "Save medication");
  submit.type = "submit";
  let busy = false;
  let removeButton;
  if (item) {
    removeButton = holdButton("delete medication", async () => {
      if (busy) return;
      busy = true;
      removeButton.disabled = true;
      cancel.disabled = true;
      submit.disabled = true;
      try { await remove(item); dialog.close(); }
      catch (err) { error.textContent = err.message; }
      finally { busy = false; removeButton.disabled = false; cancel.disabled = false; submit.disabled = false; }
    }, `Delete ${item.title}? This cannot be undone.`, "records-delete");
    actions.append(removeButton);
  }
  actions.append(cancel, submit);
  form.append(title, grid, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(form);
    const medicationName = String(data.get("name") || "").trim();
    const start = String(data.get("start_date") || "");
    const end = String(data.get("end_date") || "");
    const dosage = String(data.get("dosage") || "");
    const doseCount = String(data.get("doses_per_day") || "");
    const notes = String(data.get("notes") || "");
    const bytes = (value) => new TextEncoder().encode(value).length;
    if (!medicationName || bytes(medicationName) > 200 || medicationName.includes("\0")) {
      error.textContent = "Enter a medication name of at most 200 bytes."; return;
    }
    if (bytes(dosage) > 500 || dosage.includes("\0") || bytes(notes) > 20000 || notes.includes("\0")) {
      error.textContent = "Dosage or additional information is too long."; return;
    }
    if (doseCount && (!/^\d+$/.test(doseCount) || Number(doseCount) < 1 || Number(doseCount) > 100)) {
      error.textContent = "Doses per day must be an integer from 1 to 100."; return;
    }
    if (!medicationValidDate(start) || (end && (!medicationValidDate(end) || end < start))) {
      error.textContent = "Enter a valid start date and an end date on or after it."; return;
    }
    const details = { ...(item?.details || {}), doses_per_day: doseCount, dosage, recurrence: "daily", end_date: end };
    const updated = {
      ...(item || {}), kind: "medication", title: medicationName, date: start,
      priority: item?.priority || "medium", completed: item?.completed || false, notes, details
    };
    error.textContent = "";
    busy = true;
    submit.disabled = true;
    cancel.disabled = true;
    if (removeButton) removeButton.disabled = true;
    try { await save(updated); dialog.close(); }
    catch (err) { error.textContent = err.message; }
    finally { busy = false; submit.disabled = false; cancel.disabled = false; if (removeButton) removeButton.disabled = false; }
  });
  if (item && typeof mountItemShowcase === "function") mountItemShowcase(dialog, form, item, { isEditorBusy: () => busy });
  showAppDialog(dialog);
}

if (typeof module !== "undefined" && module.exports) module.exports = { medicationValidDate };
