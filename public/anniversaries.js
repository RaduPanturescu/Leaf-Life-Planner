"use strict";

function anniversaryName(item) {
  return item.details?.person?.trim() || item.title;
}

function renderAnniversaries(items) {
  const container = $("#list-items");
  container.replaceChildren();
  if (!items.length) {
    container.append(el("p", "empty", "Add someone to remember their birthday."));
    if (typeof animateFeedRows === "function") animateFeedRows("list:anniversary", []);
    return;
  }
  const grid = el("div", "birthday-grid");
  const motionRows = [];
  items.forEach((item) => {
    const name = anniversaryName(item);
    const button = el("button", "birthday-person");
    button.type = "button";
    const avatar = el("span", "birthday-avatar");
    if (item.details?.photo && recordPhotoPattern.test(item.details.photo)) {
      const image = document.createElement("img");
      image.src = item.details.photo;
      image.alt = "";
      avatar.append(image);
    } else {
      avatar.textContent = name.trim().charAt(0).toUpperCase();
    }
    const date = item.date ? parseDate(item.date).toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "Birthday not set";
    button.append(avatar, el("strong", "", name), el("span", "birthday-date", date));
    button.setAttribute("aria-label", `${name}, ${date}. View birthday details`);
    button.addEventListener("click", () => openAnniversary(item));
    grid.append(button);
    motionRows.push([button, item.id]);
  });
  container.append(grid);
  if (typeof animateFeedRows === "function") animateFeedRows("list:anniversary", motionRows);
}

function openAnniversary(item = null) {
  if (document.querySelector(".birthday-dialog[open]")) return;
  const dialog = el("dialog", "birthday-dialog");
  const editor = document.createElement("form");
  const title = el("h2", "", item ? "Birthday details" : "Add birthday");
  title.id = "birthday-dialog-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const grid = el("div", "records-form-grid");
  recordInput(grid, "Person's name", "name", "text", item ? anniversaryName(item) : "", true);
  recordInput(grid, "Birthday", "birthday", "date", item?.date, true);
  recordInput(grid, "Gift ideas", "gift_ideas", "textarea", item?.details?.gift_ideas);
  recordInput(grid, "Extra info", "notes", "textarea", item?.notes);
  const upload = el("label", "birthday-upload", "Profile photo (PNG, JPEG or WebP; up to 1 MiB)");
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp";
  upload.append(input);
  let photo = item?.details?.photo || "";
  let busy = false;
  const photoStatus = el("p", "records-muted");
  const removePhoto = recordButton("Remove photo", () => { photo = ""; updatePhoto(); });
  const updatePhoto = () => {
    photoStatus.textContent = photo ? "Photo added" : "No photo added";
    removePhoto.hidden = !photo;
  };
  updatePhoto();
  const error = el("p", "error");
  error.setAttribute("role", "alert");
  const actions = el("div", "records-dialog-actions");
  const cancel = recordButton("Cancel", () => dialog.close());
  const submit = el("button", "primary", "Save birthday");
  submit.type = "submit";
  if (item) {
    const removeButton = holdButton("delete birthday", async () => {
      if (busy) return;
      busy = true;
      removeButton.disabled = true;
      cancel.disabled = submit.disabled = true;
      try { await remove(item); dialog.close(); }
      catch (err) { error.textContent = err.message; }
      finally { busy = false; removeButton.disabled = cancel.disabled = submit.disabled = false; }
    }, `Delete ${anniversaryName(item)}'s birthday? This cannot be undone.`, "records-delete");
    actions.append(removeButton);
  }
  actions.append(cancel, submit);
  editor.append(title, grid, upload, photoStatus, removePhoto, error, actions);
  dialog.append(editor);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    error.textContent = "";
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || 4 * Math.ceil(file.size / 3) + 32 > 1024 * 1024) {
      error.textContent = "Choose a PNG, JPEG or WebP photo under 1 MiB.";
      input.value = "";
      return;
    }
    busy = true;
    submit.disabled = true;
    try {
      photo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("Could not read the photo."));
        reader.onabort = () => reject(new Error("Photo reading was cancelled."));
        reader.readAsDataURL(file);
      });
      if (typeof photo !== "string" || !recordPhotoPattern.test(photo)) throw new Error("Could not read a valid photo.");
      updatePhoto();
    } catch (err) { error.textContent = err.message; }
    finally { input.value = ""; busy = false; submit.disabled = false; }
  });
  editor.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(editor);
    const name = String(data.get("name") || "").trim();
    const gifts = String(data.get("gift_ideas") || "").trim();
    if (!name || new TextEncoder().encode(name).length > 200) { error.textContent = "Enter a name of at most 200 bytes."; return; }
    if (new TextEncoder().encode(gifts).length > 5000) { error.textContent = "Gift ideas must be at most 5000 bytes."; return; }
    const details = { ...(item?.details || {}), gift_ideas: gifts };
    if (item?.details?.person) details.person = name;
    if (photo) details.photo = photo; else delete details.photo;
    const updated = {
      ...(item || {}), kind: "anniversary", title: item?.details?.person ? item.title : name, date: data.get("birthday"),
      priority: item?.priority || "medium", completed: item?.completed || false,
      notes: String(data.get("notes") || ""), details
    };
    error.textContent = "";
    busy = true;
    submit.disabled = true;
    cancel.disabled = true;
    try { await save(updated); dialog.close(); }
    catch (err) { error.textContent = err.message; }
    finally { busy = false; submit.disabled = false; cancel.disabled = false; }
  });
  if (item) mountItemShowcase(dialog, editor, item, { isEditorBusy: () => busy });
  showAppDialog(dialog);
}
