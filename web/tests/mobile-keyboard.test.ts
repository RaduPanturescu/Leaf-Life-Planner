import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileKeyboard } from '../src/lib/mobile-keyboard';

test('mobile keyboard follows focus and viewport, and removes its listeners', () => {
  const names = ['window', 'document', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
  const original = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
  const win = Object.assign(new EventTarget(), {
    visualViewport: viewport,
    innerHeight: 844,
    matchMedia: () => mobile
  });
  const mobile = { matches: true };
  const doc = Object.assign(new EventTarget(), { activeElement: null as unknown });
  const properties = new Map<string, string>();
  const classes = new Set<string>();
  const dialog = {
    classList: { add: (value: string) => classes.add(value), remove: (value: string) => classes.delete(value) },
    style: {
      setProperty: (name: string, value: string) => properties.set(name, value),
      removeProperty: (name: string) => properties.delete(name)
    },
    matches: () => true,
    contains: (element: unknown) => element === dialog,
    parentElement: null,
    scrollHeight: 1000,
    clientHeight: 400,
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 8, bottom: 428 })
  };
  const field = {
    closest: () => dialog,
    parentElement: dialog,
    getBoundingClientRect: () => ({ top: 600 - dialog.scrollTop, bottom: 640 - dialog.scrollTop })
  };
  let next = 0;
  const frames = new Map<number, FrameRequestCallback>();
  Object.assign(globalThis, {
    window: win,
    document: doc,
    getComputedStyle: () => ({ overflowY: 'auto' }),
    requestAnimationFrame: (callback: FrameRequestCallback) => { frames.set(++next, callback); return next; },
    cancelAnimationFrame: (id: number) => frames.delete(id)
  });
  function flush() {
    for (const [id, callback] of frames) {
      frames.delete(id);
      callback(0);
    }
  }
  try {
    const cleanup = mobileKeyboard();
    doc.activeElement = field;
    doc.dispatchEvent(new Event('focusin'));
    flush();
    assert.equal(classes.size, 0);

    viewport.height = 444;
    viewport.offsetTop = 4;
    viewport.dispatchEvent(new Event('resize'));
    flush();
    assert.ok(classes.has('keyboard-visible'));
    assert.equal(properties.get('--keyboard-top'), '12px');
    assert.equal(properties.get('--keyboard-height'), '428px');
    assert.equal(dialog.scrollTop, 220);

    // Keyboard focus can move to another control while the keyboard is open.
    dialog.scrollTop = 0;
    doc.dispatchEvent(new Event('focusin'));
    flush();
    assert.equal(dialog.scrollTop, 220);

    viewport.scale = 2;
    viewport.dispatchEvent(new Event('scroll'));
    flush();
    assert.equal(classes.size, 0);
    assert.equal(properties.size, 0);

    viewport.scale = 1;
    mobile.matches = false;
    win.dispatchEvent(new Event('resize'));
    flush();
    assert.equal(classes.size, 0);
    mobile.matches = true;
    viewport.dispatchEvent(new Event('resize'));
    flush();
    assert.ok(classes.has('keyboard-visible'));

    doc.activeElement = null;
    doc.dispatchEvent(new Event('focusout'));
    flush();
    assert.equal(classes.size, 0);
    doc.activeElement = field;
    doc.dispatchEvent(new Event('focusin'));
    flush();
    cleanup();
    assert.equal(classes.size, 0);
    viewport.dispatchEvent(new Event('resize'));
    doc.dispatchEvent(new Event('focusin'));
    assert.equal(frames.size, 0);

    win.visualViewport = null as unknown as typeof viewport;
    mobileKeyboard()();
  } finally {
    names.forEach((name, index) => {
      if (original[index]) Object.defineProperty(globalThis, name, original[index]!);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});
