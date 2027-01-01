import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

// Synthetic touch events exercise the recognizers in WebKit without Chromium's CDP.
async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.evaluate(({ from, to }) => {
    const target = document.elementFromPoint(from.x, from.y);
    if (!target) throw new Error('Touch start is outside the viewport');
    const point = (coordinates: { x: number; y: number }) => ({
      identifier: 17, clientX: coordinates.x, clientY: coordinates.y, target
    });
    const send = (type: string, touches: ReturnType<typeof point>[], changedTouches: ReturnType<typeof point>[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        touches: { value: touches },
        changedTouches: { value: changedTouches }
      });
      target.dispatchEvent(event);
    };
    send('touchstart', [point(from)], [point(from)]);
    send('touchmove', [point(to)], [point(to)]);
    send('touchend', [], [point(to)]);
  }, { from, to });
}

test('mobile touch recognizers navigate months and open and close panels', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const menu = page.locator('#menu-button');
  await swipe(page, { x: 8, y: 120 }, { x: 115, y: 121 });
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await swipe(page, { x: 180, y: 85 }, { x: 70, y: 85 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');

  const drawer = page.getByRole('dialog', { name: 'Day details' });
  await swipe(page, { x: 383, y: 160 }, { x: 270, y: 160 });
  await expect(drawer).toBeVisible();
  await swipe(page, { x: 30, y: 25 }, { x: 155, y: 25 });
  await expect(drawer).toHaveCount(0);

  const grid = page.locator('#calendar-grid');
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const title = page.locator('#month-title');
  await expect(title).toHaveText('June 2026');
  await swipe(page, { x: box.x + 180, y: box.y + 40 }, { x: box.x + 60, y: box.y + 40 });
  await expect(title).toHaveText('July 2026');
  await swipe(page, { x: box.x + 80, y: box.y + 40 }, { x: box.x + 200, y: box.y + 40 });
  await expect(title).toHaveText('June 2026');
  await swipe(page, { x: box.x + 80, y: box.y + 40 }, { x: box.x + 110, y: box.y + 140 });
  await expect(title).toHaveText('June 2026');
  await expect(drawer).toHaveCount(0);
});
