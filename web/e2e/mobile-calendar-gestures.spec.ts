import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

test('mobile edge gestures and month swipes preserve taps and vertical scrolling', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await expect(page.locator('.day-card')).toHaveClass(/today-backdrop/);
    expect(await page.locator('.day-card').evaluate((element) => getComputedStyle(element, '::before').backdropFilter)).toBe('blur(7px)');
  }
  const menu = page.locator('#menu-button');
  await expect(page.locator('#sidebar')).toHaveAttribute('inert', '');
  await swipe(page, { x: 8, y: 120 }, { x: 40, y: 121 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await swipe(page, { x: 8, y: 120 }, { x: 110, y: 220 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => window.scrollTo(0, 0));
  await swipe(page, { x: 8, y: 120 }, { x: 120, y: 122 });
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await swipe(page, { x: 180, y: 85 }, { x: 75, y: 86 });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#sidebar')).toHaveCSS('transition-duration', '0s');

  await swipe(page, { x: 383, y: 160 }, { x: 270, y: 161 });
  const drawer = page.locator('.day-drawer');
  await expect(drawer).toBeVisible();
  await swipe(page, { x: 30, y: 25 }, { x: 155, y: 26 });
  await expect(drawer).toHaveCount(0);

  const grid = page.locator('#calendar-grid');
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const title = page.locator('#month-title');
  await expect(title).toHaveText('June 2026');
  await swipe(page, { x: box.x + 180, y: box.y + 20 }, { x: box.x + 60, y: box.y + 22 });
  await expect(title).toHaveText('July 2026');
  await expect(drawer).toHaveCount(0);
  const beforeScroll = await page.evaluate(() => window.scrollY);
  await swipe(page, { x: box.x + 80, y: box.y + 180 }, { x: box.x + 110, y: box.y + 50 });
  await expect(title).toHaveText('July 2026');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeScroll);
  await page.locator('#today-button').click();
  await expect(title).toHaveText('June 2026');
  await page.locator('[data-day="2026-06-15"] .date-number').tap();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Close day details' }).click();
  await expect(drawer).toHaveCount(0);
  await page.getByRole('button', { name: 'Add new', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Event name').fill('Swipe test event');
  await page.getByRole('dialog').getByRole('button', { name: 'Save Item' }).click();
  const chip = page.locator('[data-day="2026-06-15"] .calendar-entry').getByText('Swipe test event');
  await chip.tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const chipBox = (await chip.boundingBox())!;
  const destination = (await page.locator('[data-day="2026-06-16"]').boundingBox())!;
  await swipe(page, { x: chipBox.x + 10, y: chipBox.y + 5 }, { x: destination.x + 20, y: destination.y + 40 });
  await expect(title).toHaveText('June 2026');
  await expect(page.locator('[data-day="2026-06-16"]')).toContainText('Swipe test event');
  await expect(page.locator('.drag-preview')).toHaveCount(0);
  await page.evaluate(() => new Promise<void>((resolve) => {
    let previous = window.scrollY, stable = 0;
    const start = performance.now();
    function check() {
      const current = window.scrollY;
      stable = current === previous ? stable + 1 : 0;
      previous = current;
      if (stable >= 8 || performance.now() - start > 2000) resolve();
      else requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }));
  await page.locator('[data-day="2026-06-16"] .date-number').tap();
  await expect(drawer).toBeVisible();
  await page.getByRole('dialog', { name: 'Day details' }).getByRole('button', { name: 'Close day details' }).click();
  await expect(page.locator('.day-card')).not.toHaveClass(/today-backdrop/);
});
