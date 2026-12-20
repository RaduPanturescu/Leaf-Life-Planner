import { expect, test } from '@playwright/test';
test('saved finances, birthday image and linked profile activities', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const id = String(Date.now());
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('dialog');
  async function save() {
    await btn('Save').click();
    await expect(editor).toBeHidden();
  }
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await btn('Budget').click();
  await btn('Transaction').click();
  await editor.getByLabel('Description').fill('Food ' + id);
  await editor.getByLabel('Amount').fill('13.59');
  await save();
  await expect(page.getByText('Food ' + id)).toBeVisible();
  await page.screenshot({ path: '.wrangler/budget.png' });
  await btn('Add card').click();
  await editor.getByLabel('Card nickname').fill('Travel ' + id);
  await editor.getByLabel('Credit limit').fill('1000');
  await save();
  await expect(page.getByText('Travel ' + id)).toBeVisible();
  await btn('Anniversaries').click();
  await btn('Add new').click();
  await editor.getByLabel('Person’s name').fill('Friend ' + id);
  await editor.getByLabel('Birthday', { exact: true }).fill('2000-02-29');
  const image = await page.screenshot();
  await editor
    .locator('input[type=file]')
    .setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: image });
  await expect(editor.getByAltText('Preview attachment')).toBeVisible();
  await save();
  await expect(page.getByText('Friend ' + id)).toBeVisible();
  await btn('Vehicles').click();
  await btn('Add new').click();
  await editor.getByLabel('Name', { exact: true }).fill('Car ' + id);
  await editor.getByLabel('Mileage').fill('2400');
  await save();
  await page
    .locator('details.panel')
    .filter({ hasText: 'Car ' + id })
    .getByRole('button', { name: 'Add activity' })
    .click();
  await editor.getByLabel('Name', { exact: true }).fill('Oil ' + id);
  await save();
  await expect(page.getByText('Oil ' + id)).toBeVisible();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
