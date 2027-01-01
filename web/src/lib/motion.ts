import { tick } from 'svelte';

/** Motion shared by Svelte views. All browser access happens after mount. */
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const easing = 'cubic-bezier(.2,.8,.2,1)';

export async function slidePill(button: HTMLButtonElement, change: () => void) {
  const group = button.parentElement!;
  const old = group.querySelector('button[aria-pressed="true"]');
  const before = old?.getBoundingClientRect();
  change();
  if (old === button || !before || reduced()) return;
  await tick();
  if (!button.isConnected || button.getAttribute('aria-pressed') !== 'true') return;
  const after = button.getBoundingClientRect(),
    parent = group.getBoundingClientRect();
  const left = Math.min(before.left, after.left),
    right = Math.max(before.right, after.right);
  const marker = document.createElement('span');
  group.querySelector('.budget-pill-marker')?.remove();
  marker.setAttribute('aria-hidden', 'true');
  marker.className = 'budget-pill-marker';
  marker.style.top = after.top - parent.top + 'px';
  marker.style.height = after.height + 'px';
  group.appendChild(marker);
  group.classList.add('is-pill-moving');
  const frame = (x: number, width: number, offset: number) => ({
    left: x - parent.left + 'px',
    width: width + 'px',
    offset
  });
  const animation = marker.animate(
    [
      frame(before.left, before.width, 0),
      frame(left, right - left, 0.48),
      frame(after.left, after.width, 1)
    ],
    { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' }
  );
  animation.onfinish = animation.oncancel = () => {
    if (!marker.isConnected) return;
    group.classList.remove('is-pill-moving');
    marker.remove();
  };
}

export function animateLogo(button: HTMLButtonElement) {
  const logo = button.querySelector<SVGElement>('.brand-icon')!;
  const leaf = button.querySelector<SVGElement>('.brand-leaf-left')!;
  for (const element of [logo, leaf]) {
    for (const animation of element.getAnimations()) animation.cancel();
  }
  if (reduced()) return;
  logo.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.13, .78)', offset: 0.28 },
      { transform: 'scale(.94, 1.1)', offset: 0.6 },
      { transform: 'scale(1)' }
    ],
    { duration: 450, easing: 'ease-out' }
  );
  leaf.animate(
    [
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, offset: 0 },
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, offset: 0.15 },
      { transform: 'translate(-8px, -12px) rotate(-22deg)', opacity: 1, offset: 0.34 },
      { transform: 'translate(-22px, 4px) rotate(18deg)', opacity: 1, offset: 0.54 },
      { transform: 'translate(-32px, 30px) rotate(-32deg)', opacity: 1, offset: 0.72 },
      { transform: 'translate(-40px, 48px) rotate(20deg)', opacity: 0, offset: 0.85 },
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 0, offset: 0.86 },
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, offset: 1 }
    ],
    { duration: 1900, easing: 'ease-in-out' }
  );
}

export function animateFromOrigin(dialog: HTMLDialogElement, origin: Element | null) {
  if (!origin || reduced()) return;
  const from = origin.getBoundingClientRect(),
    to = dialog.getBoundingClientRect();
  if (!from.width || !from.height || !to.width || !to.height) return;
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top - to.height / 2;
  dialog.animate(
    [
      { opacity: 0, transform: `translate(${x}px,${y}px) scale(.92)` },
      { opacity: 1, transform: 'none' }
    ],
    { duration: 230, easing }
  );
}

export function magnetic(button: HTMLElement) {
  const label = button.querySelector<HTMLElement>('.magnetic-label')!;
  function move(e: PointerEvent) {
    if (reduced() || e.pointerType !== 'mouse') return;
    const rect = button.getBoundingClientRect();
    const x = (e.clientX - rect.left - rect.width / 2) * 0.1,
      y = (e.clientY - rect.top - rect.height / 2) * 0.1;
    button.style.transform = `translate(${x}px,${y}px)`;
    label.style.transform = `translate(${x * 0.6}px,${y * 0.6}px)`;
  }
  function leave() {
    button.style.transform = label.style.transform = '';
  }
  button.addEventListener('pointermove', move);
  button.addEventListener('pointerleave', leave);
  return () => {
    button.removeEventListener('pointermove', move);
    button.removeEventListener('pointerleave', leave);
  };
}

export function glide(next: HTMLElement) {
  const nav = next.closest('nav'),
    current = nav?.querySelector('.nav-item.active');
  if (!nav || !current || current === next || reduced()) return;
  const from = current.getBoundingClientRect(),
    to = next.getBoundingClientRect(),
    parent = nav.getBoundingClientRect();
  const marker = document.createElement('span');
  marker.className = 'nav-glide';
  Object.assign(marker.style, {
    top: to.top - parent.top + 'px',
    left: to.left - parent.left + 'px',
    height: to.height + 'px'
  });
  nav.appendChild(marker);
  const a = marker.animate(
    [{ transform: `translateY(${from.top - to.top}px) scaleY(.55)` }, { transform: 'none' }],
    { duration: 280, easing }
  );
  a.onfinish = a.oncancel = () => marker.remove();
}

export function confetti(x: number, y: number) {
  if (reduced()) return;
  const burst = document.createElement('div');
  burst.className = 'todo-confetti';
  burst.setAttribute('aria-hidden', 'true');
  Object.assign(burst.style, { left: x + 'px', top: y + 'px' });
  for (let i = 0; i < 32; i++) {
    const el = document.createElement('span'),
      angle = Math.random() * Math.PI * 2,
      r = 55 + Math.random() * 105;
    el.className = 'todo-confetti-piece';
    el.style.setProperty('--todo-x', Math.cos(angle) * r + 'px');
    el.style.setProperty('--todo-y', Math.sin(angle) * r + 36 + 'px');
    el.style.setProperty('--todo-rotation', Math.round((Math.random() * 2 - 1) * 1080) + 'deg');
    el.style.setProperty('--todo-colour', ['#4c75dc', '#e7a948', '#dc6b82', '#69a98b'][i % 4]);
    burst.appendChild(el);
  }
  document.body.appendChild(burst);
  setTimeout(() => burst.remove(), 1700);
}

/** Apply stagger to newly visible rows only. Preserve focus and pointer input mid-animation. */
export function feed(root: HTMLElement) {
  const selector =
    '.day-entry,.list-entry,.records-card,.records-activity,.birthday-person,.loan-property,.budget-transaction,.budget-category,.admin-user';
  const active = new Set<Animation>();
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  let seen = new Set<string | HTMLElement>();
  function reveal() {
    const next = new Set<string | HTMLElement>();
    const stagger = new Map<string, number>();
    for (const row of root.querySelectorAll<HTMLElement>(selector)) {
      if (row.hasAttribute('data-feed-skip')) continue;
      const key = row.dataset.todoId || row.dataset.itemId || row;
      if (row.closest('[hidden],.hidden,details:not([open]) > :not(summary)')) continue;
      if (seen.has(key)) {
        next.add(key);
        continue;
      }
      const rect = row.getBoundingClientRect();
      if (
        !rect.width ||
        !rect.height ||
        rect.bottom <= 0 ||
        rect.right <= 0 ||
        rect.left >= innerWidth ||
        rect.top >= innerHeight
      )
        continue;
      next.add(key);
      const group = row.matches('.budget-category') ? 'category' : 'entry';
      const index = stagger.get(group) ?? 0;
      if (media.matches || index >= 8 || row.contains(document.activeElement)) continue;
      stagger.set(group, index + 1);
      const a = row.animate(
        row.matches('.day-entry')
          ? [{ opacity: 0.85 }, { opacity: 1 }]
          : [
              { opacity: 0.85, transform: 'translateY(10px)' },
              { opacity: 1, transform: 'none' }
            ],
        { duration: 220, delay: index * 50, easing: 'ease-out', fill: 'backwards' }
      );
      const cancel = () => a.cancel();
      active.add(a);
      row.addEventListener('pointerdown', cancel);
      row.addEventListener('focusin', cancel);
      a.onfinish = a.oncancel = () => {
        active.delete(a);
        row.removeEventListener('pointerdown', cancel);
        row.removeEventListener('focusin', cancel);
      };
    }
    seen = next;
  }
  function cancelAll() {
    for (const a of active) a.cancel();
  }
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (c) =>
          c.type === 'attributes' ||
          [...c.addedNodes, ...c.removedNodes].some(
            (n) => n instanceof Element && (n.matches(selector) || n.querySelector(selector))
          )
      )
    )
      reveal();
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'hidden']
  });
  media.addEventListener('change', cancelAll);
  reveal();
  return () => {
    observer.disconnect();
    media.removeEventListener('change', cancelAll);
    cancelAll();
  };
}

/** Only a press and release on the same backdrop dismisses a modal. Its cancel handler can veto. */
export function backdrop() {
  let pointer: { id: number; dialog: HTMLDialogElement } | undefined;
  const outside = (e: PointerEvent) => {
    const dialog = e.target;
    if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      return dialog;
  };
  function down(e: PointerEvent) {
    const dialog = outside(e);
    pointer = dialog && e.button === 0 && e.isPrimary ? { dialog, id: e.pointerId } : undefined;
  }
  function cancel() {
    pointer = undefined;
  }
  function up(e: PointerEvent) {
    const dialog = outside(e),
      start = pointer;
    cancel();
    if (
      dialog &&
      start?.id === e.pointerId &&
      start.dialog === dialog &&
      !dialog.hasAttribute('data-busy')
    ) {
      if (typeof dialog.requestClose === 'function') dialog.requestClose();
      else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    }
  }
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', cancel, true);
  return () => {
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('pointerup', up, true);
    document.removeEventListener('pointercancel', cancel, true);
  };
}
