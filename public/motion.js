"use strict";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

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

function setupHoldToConfirm(button, confirmAction, confirmation = "Delete this item?") {
  let timer = null;
  let holding = false;
  let completed = false;
  let pointerId = null;
  const duration = 1200;

  function start() {
    if (holding || button.disabled) return;
    holding = true;
    completed = false;
    button.classList.add("holding");
    timer = setTimeout(() => {
      holding = false;
      completed = true;
      timer = null;
      button.classList.remove("holding");
      confirmAction();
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
    if (event.detail !== 0 || completed) return;
    if (window.confirm(confirmation)) confirmAction();
  });
  const dialog = button.closest("dialog");
  if (dialog) dialog.addEventListener("close", () => { pointerId = null; cancel(); completed = false; });
}

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".magnetic").forEach(setupMagnetic);
});
