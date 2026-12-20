"use strict";

(function () {
  const key = "daymark-theme";
  let saved;
  try {
    saved = localStorage.getItem(key);
  } catch (error) {
    console.warn("Theme preference is unavailable.", error);
  }
  const initial = saved === "light" || saved === "dark"
    ? saved
    : (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.setAttribute("aria-pressed", String(theme === "dark"));
      const label = theme === "dark" ? "Light mode" : "Dark mode";
      button.setAttribute("aria-label", label);
      button.querySelector("span").textContent = label;
    });
  }

  apply(initial);
  document.addEventListener("DOMContentLoaded", () => {
    apply(initial);
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        apply(theme);
        try {
          localStorage.setItem(key, theme);
        } catch (error) {
          console.warn("Could not save theme preference.", error);
          const notice = document.querySelector("#notice");
          if (notice && !document.querySelector("#app").classList.contains("hidden")) {
            notice.textContent = "Your theme preference could not be saved.";
            notice.classList.remove("hidden");
          } else {
            button.title = "Your theme preference could not be saved.";
          }
        }
      });
    });
  });
})();
