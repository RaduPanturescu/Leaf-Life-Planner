"use strict";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Each scope remembers logical row identities, even when its renderer replaces the DOM.
const feedMotionSeen = new Map();
const feedMotionActive = new Set();
let activeFeedView = null;
function activateFeedView(view, day) {
  const next = view === "calendar" ? `calendar:${day}` : view;
  if (next === activeFeedView) return;
  activeFeedView = next;
  feedMotionSeen.clear();
  feedMotionActive.forEach((animation) => animation.cancel());
}
function resetFeedMotion(scope, identities) {
  if (!identities) {
    feedMotionSeen.delete(scope);
    return;
  }
  const seen = feedMotionSeen.get(scope);
  if (seen) identities.forEach((key) => seen.delete(String(key)));
}
function animateFeedRows(scope, entries, { translate = true } = {}) {
  const previous = feedMotionSeen.get(scope) || new Set();
  const keys = new Set(entries.map(([, key]) => String(key)));
  const seen = new Set([...previous].filter((key) => keys.has(key)));
  let stagger = 0;
  for (const [row, identity] of entries) {
    const key = String(identity);
    if (!row || !row.getBoundingClientRect) continue;
    const rect = row.getBoundingClientRect();
    const visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
      rect.top < window.innerHeight && rect.left < window.innerWidth;
    if (!visible) continue;
    const alreadySeen = seen.has(key);
    seen.add(key);
    if (alreadySeen || reducedMotion.matches || !row.animate || stagger >= 8 ||
        row === document.activeElement || row.contains(document.activeElement)) continue;
    const keyframes = translate
      ? [{ opacity: .85, transform: "translateY(10px)" }, { opacity: 1, transform: "translateY(0)" }]
      : [{ opacity: .85 }, { opacity: 1 }];
    const animation = row.animate(
      keyframes,
      { duration: 220, delay: stagger++ * 50, easing: "ease-out", fill: "backwards" }
    );
    const cancel = () => animation.cancel();
    const cleanup = () => {
      row.removeEventListener("focusin", cancel);
      row.removeEventListener("pointerdown", cancel);
      feedMotionActive.delete(animation);
    };
    row.addEventListener("focusin", cancel);
    row.addEventListener("pointerdown", cancel);
    animation.onfinish = cleanup;
    animation.oncancel = cleanup;
    feedMotionActive.add(animation);
  }
  feedMotionSeen.delete(scope);
  feedMotionSeen.set(scope, seen);
  if (feedMotionSeen.size > 50) feedMotionSeen.delete(feedMotionSeen.keys().next().value);
}
if (reducedMotion.addEventListener) reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) feedMotionActive.forEach((animation) => animation.cancel());
});

let dialogScrollLock = null;
function showAppDialog(dialog) {
  dialog.showModal();
  let backdropPointer = null;
  const outside = (event) => {
    if (event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };
  const pointerDown = (event) => {
    backdropPointer = event.isPrimary && event.button === 0 && outside(event) ? event.pointerId : null;
  };
  const pointerUp = (event) => {
    const dismiss = backdropPointer !== null && event.pointerId === backdropPointer && outside(event);
    backdropPointer = null;
    if (!dismiss) return;
    if (typeof dialog.requestClose === "function") dialog.requestClose();
    else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
  };
  const pointerCancel = () => { backdropPointer = null; };
  dialog.addEventListener("pointerdown", pointerDown);
  dialog.addEventListener("pointerup", pointerUp);
  dialog.addEventListener("pointercancel", pointerCancel);
  if (!dialogScrollLock) {
    const body = document.body;
    const properties = ["position", "top", "left", "width"];
    dialogScrollLock = {
      x: window.scrollX, y: window.scrollY,
      styles: Object.fromEntries(properties.map((property) => [property, body.style[property]]))
    };
    body.style.position = "fixed";
    body.style.top = `-${dialogScrollLock.y}px`;
    body.style.left = `-${dialogScrollLock.x}px`;
    body.style.width = "100%";
  }
  dialog.addEventListener("close", () => {
    dialog.removeEventListener("pointerdown", pointerDown);
    dialog.removeEventListener("pointerup", pointerUp);
    dialog.removeEventListener("pointercancel", pointerCancel);
    if (document.querySelector("dialog:modal") || !dialogScrollLock) return;
    const { x, y, styles } = dialogScrollLock;
    dialogScrollLock = null;
    Object.assign(document.body.style, styles);
    window.scrollTo(x, y);
  }, { once: true });
}

function revealDay(element) {
  if (reducedMotion.matches || !element.animate) return;
  element.animate(
    [{ clipPath: "inset(0 0 100% 0)", opacity: .7 }, { clipPath: "inset(0)", opacity: 1 }],
    { duration: 180, easing: "ease-out" }
  );
}

function animateFromOrigin(dialog, origin) {
  if (reducedMotion.matches || !origin || !dialog.animate) return;
  const source = origin.getBoundingClientRect();
  const target = dialog.getBoundingClientRect();
  if (!source.width || !source.height || !target.width || !target.height) return;
  const x = source.left + source.width / 2 - (target.left + target.width / 2);
  const y = source.top + source.height / 2 - (target.top + target.height / 2);
  dialog.animate(
    [{ opacity: 0, transform: `translate(${x}px, ${y}px) scale(.92)` }, { opacity: 1, transform: "translate(0, 0) scale(1)" }],
    { duration: 230, easing: "cubic-bezier(.2,.8,.2,1)" }
  );
}

function setupMagnetic(button) {
  const label = button.querySelector(".magnetic-label");
  button.addEventListener("pointermove", (event) => {
    if (reducedMotion.matches || event.pointerType !== "mouse") return;
    const box = button.getBoundingClientRect();
    const x = (event.clientX - box.left - box.width / 2) * 0.1;
    const y = (event.clientY - box.top - box.height / 2) * 0.1;
    button.style.transform = `translate(${x}px, ${y}px)`;
    label.style.transform = `translate(${x * 0.6}px, ${y * 0.6}px)`;
  });
  button.addEventListener("pointerleave", () => {
    button.style.transform = "";
    label.style.transform = "";
  });
}

function glideNavigation(previous, next) {
  if (reducedMotion.matches || !previous || !next || previous === next || !next.animate) return;
  const nav = next.closest("nav");
  const before = previous.getBoundingClientRect();
  const after = next.getBoundingClientRect();
  const navBox = nav.getBoundingClientRect();
  const marker = document.createElement("span");
  marker.className = "nav-glide";
  marker.style.top = `${after.top - navBox.top}px`;
  marker.style.left = `${after.left - navBox.left}px`;
  marker.style.height = `${after.height}px`;
  nav.append(marker);
  const animation = marker.animate(
    [{ transform: `translateY(${before.top - after.top}px) scaleY(.55)` }, { transform: "translateY(0) scaleY(1)" }],
    { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" }
  );
  animation.onfinish = () => marker.remove();
  animation.oncancel = () => marker.remove();
}

function setupHoldToConfirm(button, confirmAction, confirmation = "Delete this item?", duration = 1200) {
  let timer = null;
  let holding = false;
  let pointerId = null;
  button.style.setProperty("--hold-duration", `${duration}ms`);

  function start() {
    if (holding || button.disabled) return;
    holding = true;
    button.classList.add("holding");
    timer = setTimeout(() => {
      holding = false;
      timer = null;
      button.classList.remove("holding");
      if (button.isConnected) confirmAction();
    }, duration);
  }
  function cancel() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    holding = false;
    button.classList.remove("holding");
  }
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    pointerId = event.pointerId;
    button.setPointerCapture(pointerId);
    start();
  });
  button.addEventListener("pointerup", (event) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    cancel();
  });
  button.addEventListener("pointermove", (event) => {
    if (!holding || event.pointerId !== pointerId) return;
    const box = button.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) cancel();
  });
  button.addEventListener("pointercancel", () => { pointerId = null; cancel(); });
  button.addEventListener("lostpointercapture", () => { pointerId = null; cancel(); });
  button.addEventListener("keydown", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) start();
  });
  button.addEventListener("keyup", (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    cancel();
  });
  button.addEventListener("blur", cancel);
  button.addEventListener("click", (event) => {
    if (event.detail !== 0) return;
    if (window.confirm(confirmation)) confirmAction();
  });
  const dialog = button.closest("dialog");
  if (dialog) dialog.addEventListener("close", () => { pointerId = null; cancel(); });
  return cancel;
}

function holdButton(label, action, confirmation, className = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `hold-button ${className}`.trim();
  button.setAttribute("aria-label", `Hold to ${label.toLowerCase()}, or activate for a confirmation prompt`);
  const fill = document.createElement("span");
  fill.className = "hold-fill";
  fill.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "hold-label";
  text.textContent = `Hold to ${label.toLowerCase()}`;
  button.append(fill, text);
  setupHoldToConfirm(button, action, confirmation);
  return button;
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".magnetic").forEach(setupMagnetic);
});
