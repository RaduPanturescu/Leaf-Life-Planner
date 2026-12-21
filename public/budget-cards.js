"use strict";

const BudgetCards = (() => {
  const brands = [["visa", "Visa"], ["mastercard", "Mastercard"], ["revolut", "Revolut"], ["bancontact", "Bancontact"]];
  const labels = Object.fromEntries(brands);

  function sampleNumber(title) {
    let seed = 0;
    for (const character of title) seed = (Math.imul(seed, 31) + character.charCodeAt(0)) >>> 0;
    const digits = Array.from({ length: 12 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return String(seed % 10);
    }).join("");
    return `0000 ${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`;
  }

  function validateName(name) {
    const trimmed = name.trim();
    return !!trimmed && !/^\d+$/.test(trimmed) &&
      !trimmed.split(/[^0-9 -]/).some((part) => (part.match(/\d/g) || []).length >= 3);
  }

  function appendEditorFields(fields, details, editing) {
    const make = (tag, text) => {
      const element = document.createElement(tag);
      if (text) element.textContent = text;
      return element;
    };
    const label = make("label", "Card brand");
    const brand = make("select");
    brand.name = "brand";
    brands.forEach(([value, name]) => {
      const option = make("option", name);
      option.value = value;
      brand.append(option);
    });
    brand.value = labels[details.brand] ? details.brand : "visa";
    label.append(brand);
    fields.append(label);
    const [year = "", month = ""] = (details.expiry_month || "").split("-");
    const legacy = editing && !details.expiry_month;
    [["expiry_month", "Expiry month (MM)", 2],
      ["expiry_year", "Expiry year (YYYY)", 4]].forEach(([name, text, maxLength]) => {
      const wrapper = make("label", text);
      const control = make("input");
      control.type = "text";
      control.inputMode = "numeric";
      control.name = name;
      control.value = name === "expiry_month" ? month : year;
      control.maxLength = maxLength;
      control.pattern = name === "expiry_month" ? "(0[1-9]|1[0-2])" : "(20[0-9]{2}|2100)";
      control.placeholder = name === "expiry_month" ? "MM" : "YYYY";
      control.required = !legacy;
      wrapper.append(control);
      fields.append(wrapper);
    });
  }

  function readEditorFields(values) {
    const brand = values.get("brand");
    const month = String(values.get("expiry_month") || "").trim();
    const year = String(values.get("expiry_year") || "").trim();
    if (!labels[brand]) throw new Error("Choose a valid card brand.");
    if ((month || year) && (!/^(0[1-9]|1[0-2])$/.test(month) || !/^(20\d{2}|2100)$/.test(year))) {
      throw new Error("Enter a valid expiry month and year.");
    }
    return { brand, ...(month ? { expiry_month: `${year}-${month}` } : {}) };
  }

  function create({ cards, header, initialIndex = 0, onChange = () => {}, onEdit = () => {}, formatMoney = (value) => value }) {
    const make = (tag, className, text) => {
      const element = document.createElement(tag);
      element.className = className;
      if (text !== undefined) element.textContent = text;
      return element;
    };
    const root = make("div", "budget-cards");
    if (!cards.length) {
      root.append(make("p", "budget-empty", "No cards yet. Add a card to track its debt and limit."));
      return root;
    }
    let index = ((initialIndex % cards.length) + cards.length) % cards.length;
    let transitioning = false, pointer = null, timer;
    const viewport = make("div", "budget-cards-viewport");
    viewport.tabIndex = 0;
    viewport.setAttribute("role", "region");
    viewport.setAttribute("aria-label", "Credit cards; use left and right arrow keys to navigate");
    const track = make("div", "budget-cards-track");
    viewport.append(track);
    const controls = make("div", "budget-cards-controls");
    const previous = make("button", "budget-cards-arrow", "←");
    previous.type = "button";
    previous.setAttribute("aria-label", "Previous credit card");
    const next = make("button", "budget-cards-arrow", "→");
    next.type = "button";
    next.setAttribute("aria-label", "Next credit card");
    const dots = make("div", "budget-cards-dots");
    dots.setAttribute("aria-label", "Choose a credit card");
    const edit = make("button", "budget-button", "Edit");
    edit.type = "button";
    const status = make("span", "budget-cards-status");
    status.setAttribute("aria-live", "polite");
    const summary = make("div", "budget-cards-summary");
    (header || root).append(edit);
    controls.append(previous, dots, next);
    root.append(viewport, controls, status, summary);

    function cardVisual(card) {
      const details = card.details || {};
      const visual = make("div", `budget-card-face budget-card-brand-${labels[details.brand] ? details.brand : "visa"}`);
      const top = make("div", "budget-card-top");
      top.append(make("span", "", "MANUAL"), make("strong", "budget-card-brand", labels[details.brand] || "Card"));
      const chip = make("span", "budget-card-chip", "▦");
      chip.setAttribute("aria-hidden", "true");
      const number = make("div", "budget-card-sample-number", sampleNumber(card.title));
      const sample = make("span", "budget-card-sample-label", "SAMPLE NUMBER · NOT A REAL CARD");
      const footer = make("div", "budget-card-footer");
      const holder = make("div", "");
      holder.append(make("small", "", "CARD NICKNAME"), make("strong", "", card.title));
      const expiry = make("div", "");
      expiry.append(make("small", "", "EXPIRES"), make("strong", "", details.expiry_month ? `${details.expiry_month.slice(5)}/${details.expiry_month.slice(0, 4)}` : "—"));
      footer.append(holder, expiry);
      visual.append(top, chip, number, sample, footer);
      return visual;
    }
    function draw() {
      track.style.transition = "none";
      track.style.transform = "translateX(-33.333333%)";
      track.replaceChildren();
      [-1, 0, 1].forEach((offset) => {
        const slide = make("div", `budget-cards-slide${offset === 0 ? " is-active" : ""}`);
        if (offset && cards.length === 1) {
          slide.setAttribute("aria-hidden", "true");
        } else {
          slide.append(cardVisual(cards[(index + offset + cards.length) % cards.length]));
          if (offset) slide.setAttribute("aria-hidden", "true");
        }
        track.append(slide);
      });
      dots.replaceChildren();
      cards.forEach((card, i) => {
        const dot = make("button", `budget-cards-dot${i === index ? " is-active" : ""}`);
        dot.type = "button";
        dot.setAttribute("aria-label", `Show card ${i + 1}: ${card.title}`);
        if (i === index) dot.setAttribute("aria-current", "true");
        dot.addEventListener("click", () => moveTo(i));
        dots.append(dot);
      });
      previous.disabled = next.disabled = cards.length < 2;
      status.textContent = `Card ${index + 1} of ${cards.length}`;
      const details = cards[index].details || {};
      summary.replaceChildren(
        make("span", "", `Outstanding debt ${formatMoney(details.debt)}`),
        make("span", "", `Limit ${formatMoney(details.limit)}`),
        make("span", "", `Available ${formatMoney(Math.max(0, (Number(details.limit) || 0) - (Number(details.debt) || 0)).toFixed(2))}`)
      );
    }
    function finish(target) {
      if (!transitioning) return;
      clearTimeout(timer);
      transitioning = false;
      viewport.classList.remove("is-transitioning", "is-moving-next", "is-moving-previous");
      index = target;
      draw();
      onChange(index);
    }
    function moveTo(target, direction) {
      if (transitioning || target === index || cards.length < 2) return;
      const delta = direction || (target > index ? 1 : -1);
      track.children[delta > 0 ? 2 : 0].replaceChildren(cardVisual(cards[target]));
      const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
      transitioning = true;
      viewport.classList.add("is-transitioning");
      viewport.classList.add(delta > 0 ? "is-moving-next" : "is-moving-previous");
      if (reduced) return finish(target);
      track.style.transition = "transform 300ms ease";
      track.style.transform = `translateX(${delta > 0 ? "-66.666667%" : "0%"})`;
      timer = setTimeout(() => finish(target), 330);
    }
    const step = (direction) => moveTo((index + direction + cards.length) % cards.length, direction);
    previous.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    edit.addEventListener("click", () => onEdit(cards[index]));
    viewport.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        step(event.key === "ArrowRight" ? 1 : -1);
      }
    });
    viewport.addEventListener("pointerdown", (event) => {
      if (transitioning || cards.length < 2 || (event.pointerType === "mouse" && event.button !== 0)) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, time: Date.now(), horizontal: false };
      if (viewport.setPointerCapture) viewport.setPointerCapture(event.pointerId);
    });
    viewport.addEventListener("pointermove", (event) => {
      if (!pointer || event.pointerId !== pointer.id) return;
      const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
      if (!pointer.horizontal && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) pointer.horizontal = true;
      if (!pointer.horizontal) return;
      track.style.transition = "none";
      track.style.transform = `translateX(calc(-33.333333% + ${dx}px))`;
    });
    function endPointer(event, cancelled) {
      if (!pointer || event.pointerId !== pointer.id) return;
      const dx = event.clientX - pointer.x;
      const velocity = Math.abs(dx) / Math.max(1, Date.now() - pointer.time);
      const swipe = !cancelled && pointer.horizontal && (Math.abs(dx) >= 45 || (Math.abs(dx) >= 20 && velocity > 0.4));
      pointer = null;
      if (swipe) step(dx < 0 ? 1 : -1);
      else {
        track.style.transition = "transform 200ms ease";
        track.style.transform = "translateX(-33.333333%)";
      }
    }
    viewport.addEventListener("pointerup", (event) => endPointer(event, false));
    viewport.addEventListener("pointercancel", (event) => endPointer(event, true));
    draw();
    return root;
  }
  return { create, appendEditorFields, readEditorFields, validateName };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BudgetCards;
