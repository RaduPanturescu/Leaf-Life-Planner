import { expect, test } from '@playwright/test';

test('administrators see recorded account activity without an online claim', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'Administration' }).click();
  const admin = page.locator('.admin-user').filter({ hasText: 'admin@example.test' });
  const member = page.locator('.admin-user').filter({ hasText: 'member@example.test' });
  await expect(admin).toContainText(/Last authenticated activity: \d{4}-\d\d-\d\d \d\d:\d\d UTC/);
  await expect(member).toContainText(/Last authenticated activity: (Never recorded|\d{4}-\d\d-\d\d \d\d:\d\d UTC)/);
  await expect(page.getByText('does not indicate who is currently online', { exact: false })).toBeVisible();
});
