import { test, expect } from '@playwright/test';

test('main theme, account preference and mobile calendar', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(20, 23, 24)');
  await expect(page.locator('.sidebar')).toHaveCSS('background-color', 'rgb(23, 27, 28)');
  await expect(page.locator('.sidebar')).toHaveCSS('width', '220px');
  await expect(page.locator('.calendar-day.selected')).toHaveCSS('background-color', 'rgb(32, 43, 59)');
  await expect(page.locator('.nav-item.active')).toHaveCSS('border-left-color', 'rgb(128, 167, 251)');
  for (const [view, name] of [
    ['calendar', 'Overview'],
    ['budget', 'Budget'],
    ['todo', 'To-do lists'],
    ['loan', 'Loans & mortgage']
  ] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.screenshot({ path: '.wrangler/svelte-' + view + '.png', animations: 'disabled' });
  }
  await page.getByRole('button', { name: 'Light mode' }).click();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator('.sidebar')).not.toBeInViewport();
  await page.screenshot({ path: '.wrangler/phone-light.png', animations: 'disabled' });
});
