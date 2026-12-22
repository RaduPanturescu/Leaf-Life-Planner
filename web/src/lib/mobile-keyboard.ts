/** Keep modal controls in the visual viewport without changing browser zoom settings. */
export function mobileKeyboard() {
  const visualViewport = window.visualViewport;
  if (!visualViewport) return () => {};
  const viewport: VisualViewport = visualViewport;

  const mobile = window.matchMedia('(max-width: 700px)');
  let adjusted: HTMLDialogElement | null = null;
  let frame = 0;

  function reset() {
    if (!adjusted) return;
    adjusted.classList.remove('keyboard-visible');
    adjusted.style.removeProperty('--keyboard-top');
    adjusted.style.removeProperty('--keyboard-height');
    adjusted = null;
  }

  function update() {
    frame = 0;
    const active = document.activeElement as HTMLElement | null;
    const dialog = active?.closest<HTMLDialogElement>('dialog[open]');
    // At a pinch zoom, leave positioning and panning to the browser.
    const keyboard = mobile.matches && Math.abs(viewport.scale - 1) <= 0.01 &&
      window.innerHeight - viewport.height - viewport.offsetTop > 80;
    if (!keyboard || !dialog || !dialog.matches(':modal')) {
      reset();
      return;
    }

    if (adjusted !== dialog) reset();
    adjusted = dialog;
    dialog.style.setProperty('--keyboard-top', `${viewport.offsetTop + 8}px`);
    dialog.style.setProperty('--keyboard-height', `${Math.max(0, viewport.height - 16)}px`);
    dialog.classList.add('keyboard-visible');

    // Scroll each containing scroller, not the page behind the modal.
    for (let parent = active?.parentElement; parent && dialog.contains(parent); parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (!/(auto|scroll)/.test(style.overflowY) || parent.scrollHeight <= parent.clientHeight) continue;
      const field = active!.getBoundingClientRect();
      const bounds = parent.getBoundingClientRect();
      const top = Math.max(bounds.top, viewport.offsetTop) + 8;
      const bottom = Math.min(bounds.bottom, viewport.offsetTop + viewport.height) - 8;
      const delta = field.top < top ? field.top - top : field.bottom > bottom ? field.bottom - bottom : 0;
      if (delta) parent.scrollTop += delta;
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  document.addEventListener('focusin', schedule);
  document.addEventListener('focusout', schedule);
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  return () => {
    document.removeEventListener('focusin', schedule);
    document.removeEventListener('focusout', schedule);
    viewport.removeEventListener('resize', schedule);
    viewport.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    if (frame) cancelAnimationFrame(frame);
    reset();
  };
}
