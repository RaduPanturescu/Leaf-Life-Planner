"use strict";

const defaultColors = { event: "#5281dd", todo: "#ca9453", admin: "#628e86", anniversary: "#b77ab7" };
let savedColors = { ...defaultColors };

function applyColors(colors) {
  for (const key of Object.keys(defaultColors)) {
    document.documentElement.style.setProperty(`--calendar-${key}`, colors[key]);
  }
}

async function loadColors() {
  const preferences = state.preview ? { colors: defaultColors } : await api("/api/preferences");
  if (!preferences || !preferences.colors || Object.keys(defaultColors).some((key) => !/^#[0-9a-f]{6}$/i.test(preferences.colors[key]))) {
    throw new Error("The server returned invalid colour settings.");
  }
  savedColors = { ...preferences.colors };
  applyColors(savedColors);
}

function setupColors() {
  const dialog = $("#colors-dialog"), form = $("#colors-form");
  $("#colors-button").addEventListener("click", () => {
    if (!savedColors) {
      showNotice("Calendar colours are unavailable. Reload to try again.");
      return;
    }
    $("#colors-note").textContent = state.preview
      ? "Preview only: colours reset when the page reloads."
      : "Colours are saved to your account.";
    for (const key of Object.keys(defaultColors)) form.elements[key].value = savedColors[key];
    $("#colors-error").textContent = "";
    showAppDialog(dialog);
  });
  $("#colors-cancel").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const colors = Object.fromEntries(Object.keys(defaultColors).map((key) => [key, form.elements[key].value]));
    const button = $("#colors-save");
    button.disabled = true;
    $("#colors-cancel").disabled = true;
    $("#colors-error").textContent = "";
    try {
      if (!state.preview) await api("/api/preferences", { method: "PUT", body: JSON.stringify({ colors }) });
      savedColors = colors;
      applyColors(colors);
      dialog.close();
    } catch (error) {
      $("#colors-error").textContent = error.message;
    } finally {
      button.disabled = false;
      $("#colors-cancel").disabled = false;
    }
  });
  dialog.addEventListener("cancel", (event) => { if ($("#colors-save").disabled) event.preventDefault(); });
}
