import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('mobile menu matches the theme control in light and dark modes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const menu = page.getByRole('button', { name: 'Menu' });
  const theme = page.locator('.theme-toggle');
  const color = (selector: string) =>
    page.locator(selector).evaluate((element) => getComputedStyle(element).color);
  await expect(menu).toBeVisible();
  await expect(menu).toHaveCSS('opacity', '1');
  await expect(menu).toHaveCSS('color', 'rgb(104, 114, 116)');
  expect(await color('.mobile-menu')).toBe(await color('.theme-toggle'));
  await theme.click();
  await page.mouse.move(0, 0);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(menu).toHaveCSS('color', 'rgb(182, 192, 193)');
  expect(await color('.mobile-menu')).toBe(await color('.theme-toggle'));
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});
