"use strict";

(() => {
  const account = document.querySelector(".account");
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "profile-trigger";
  trigger.setAttribute("aria-label", "Open account profile");
  trigger.append(account.querySelector("#avatar"), account.querySelector("#account-name").parentElement);
  account.prepend(trigger);

  const page = document.createElement("section");
  page.id = "profile-view";
  page.className = "profile-view hidden";
  page.innerHTML = `
    <section class="profile-card">
      <h2>Account details</h2>
      <p class="muted">Your email is used to sign in and cannot be changed here.</p>
      <p class="profile-email-label">Email</p><p id="profile-email" class="profile-email"></p>
      <form id="profile-name-form">
        <label>Display name<input name="display_name" autocomplete="nickname" maxlength="200" required></label>
        <p class="profile-message" role="status" aria-live="polite"></p>
        <button class="primary" type="submit">Save display name</button>
      </form>
    </section>
    <section class="profile-card">
      <h2>Change password</h2>
      <p class="muted">Enter your current password. Other sessions will be signed out. Email password recovery is not available.</p>
      <form id="profile-password-form">
        <label>Current password<input name="current_password" type="password" autocomplete="current-password" maxlength="1024" required></label>
        <label>New password<input name="new_password" type="password" autocomplete="new-password" maxlength="1024" required></label>
        <label>Confirm new password<input name="confirm_password" type="password" autocomplete="new-password" maxlength="1024" required></label>
        <p class="profile-message" role="status" aria-live="polite"></p>
        <button class="primary" type="submit">Change password</button>
      </form>
    </section>`;
  document.querySelector(".content").append(page);
  const nameForm = page.querySelector("#profile-name-form");
  const passwordForm = page.querySelector("#profile-password-form");
  let profile = null;
  let requestId = 0;

  function applyName() {
    if (!state.user) return;
    const label = profile?.display_name || state.user.email;
    document.querySelector("#account-name").textContent = label;
    const initial = Array.from(label)[0]?.toUpperCase() || "?";
    document.querySelector("#avatar").textContent = initial;
    document.querySelector("#top-avatar").textContent = initial;
  }

  async function loadProfile() {
    const user = state.user;
    if (!user) return;
    const id = ++requestId;
    try {
      const result = state.preview
        ? { email: user.email, display_name: profile?.display_name || "" }
        : await api("/api/profile");
      if (id !== requestId || state.user !== user) return;
      profile = result;
      applyName();
      page.querySelector("#profile-email").textContent = result.email;
      nameForm.elements.display_name.value = result.display_name;
      nameForm.elements.display_name.disabled = false;
      nameForm.querySelector("button").disabled = false;
      nameForm.querySelector(".profile-message").textContent = state.preview ? "Preview only: changes are not saved." : "";
    } catch (error) {
      if (id === requestId && state.user === user) {
        nameForm.querySelector(".profile-message").textContent = error.message;
      }
    }
  }

  const originalRender = render;
  render = function () {
    if (state.view !== "profile") {
      page.classList.add("hidden");
      passwordForm.reset();
      return originalRender();
    }
    if (typeof activateFeedView === "function") activateFeedView(state.view, state.selected);
    renderTicker();
    document.querySelector("#overview-stats").classList.add("hidden");
    ["#overview", "#list-view", "#admin-view", "#add-button", "#budget-heading-actions"].forEach((selector) => document.querySelector(selector).classList.add("hidden"));
    document.querySelectorAll(".nav-item").forEach((button) => button.classList.remove("active"));
    document.querySelector("#heading-title").textContent = "Profile";
    document.querySelector("#heading-subtitle").textContent = "Manage your account details.";
    page.classList.remove("hidden");
  };
  const originalEnter = enter;
  enter = async function (user) {
    ++requestId;
    profile = null;
    page.querySelector("#profile-email").textContent = "";
    nameForm.reset();
    nameForm.querySelector(".profile-message").textContent = "";
    passwordForm.reset();
    passwordForm.querySelector(".profile-message").textContent = "";
    await originalEnter(user);
    await loadProfile();
  };
  trigger.addEventListener("click", () => {
    state.view = "profile";
    setMenu(false);
    render();
    page.querySelector("#profile-email").textContent = state.user?.email || "";
    nameForm.elements.display_name.value = "";
    nameForm.elements.display_name.disabled = true;
    nameForm.querySelector("button").disabled = true;
    nameForm.querySelector(".profile-message").textContent = "Loading profile…";
    passwordForm.querySelector(".profile-message").textContent = state.preview ? "Password changes are unavailable in preview." : "";
    loadProfile();
  });
  nameForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = nameForm.querySelector(".profile-message");
    const name = nameForm.elements.display_name.value.trim();
    if (!name || Array.from(name).length > 100 || /[\u0000-\u001f\u007f-\u009f]/u.test(name)) {
      message.textContent = "Display name must be 1 to 100 characters without control characters.";
      return;
    }
    const button = nameForm.querySelector("button");
    button.disabled = true;
    const user = state.user;
    const id = ++requestId;
    try {
      const result = state.preview
        ? { email: user.email, display_name: name }
        : await api("/api/profile", { method: "PUT", body: JSON.stringify({ display_name: name }) });
      if (id !== requestId || state.user !== user) return;
      profile = result;
      nameForm.elements.display_name.value = result.display_name;
      applyName();
      message.textContent = state.preview ? "Saved in preview only." : "Display name saved.";
    } catch (error) {
      if (id === requestId && state.user === user) message.textContent = error.message;
    } finally { button.disabled = false; }
  });
  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = passwordForm.querySelector(".profile-message");
    if (state.preview) { message.textContent = "Password changes are unavailable in preview."; passwordForm.reset(); return; }
    const current = passwordForm.elements.current_password.value;
    const next = passwordForm.elements.new_password.value;
    const bytes = new TextEncoder();
    if (!current || bytes.encode(current).length > 1024 || bytes.encode(next).length < 10 || bytes.encode(next).length > 1024) {
      message.textContent = "Current password is required; the new password must be 10 to 1024 bytes.";
      return;
    }
    if (next !== passwordForm.elements.confirm_password.value) { message.textContent = "New passwords do not match."; return; }
    const button = passwordForm.querySelector("button");
    button.disabled = true;
    const user = state.user;
    try {
      await api("/api/profile/password", { method: "PUT", body: JSON.stringify({ current_password: current, new_password: next }) });
      passwordForm.reset();
      if (state.user === user) message.textContent = "Password changed. Other sessions have been signed out.";
    } catch (error) {
      if (state.user === user) message.textContent = error.message;
    } finally { button.disabled = false; }
  });
  new MutationObserver(() => { if (!document.querySelector("#app").classList.contains("hidden")) applyName(); })
    .observe(document.querySelector("#app"), { attributes: true, attributeFilter: ["class"] });
  if (state.user) loadProfile();
})();
