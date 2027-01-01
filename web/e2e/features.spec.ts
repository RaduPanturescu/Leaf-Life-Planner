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
  await page.getByRole('button', { name: /transaction$/i }).click();
  await editor.getByLabel('Transaction name').fill('Food ' + id);
  await editor.getByLabel('Amount').fill('13.59');
  await save();
  const allTransactions = page.getByRole('button', { name: 'Show all recent transactions' });
  if (await allTransactions.isVisible()) await allTransactions.click();
  await expect(page.getByText('Food ' + id)).toBeVisible();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.screenshot({ path: '.wrangler/budget.png' });
  await page.getByRole('button', { name: /add card$/i }).click();
  const nickname = 'Travel ' + id.replace(/\d/g, (digit) => 'abcdefghij'[Number(digit)]);
  await editor.getByLabel('Card nickname').fill(nickname);
  await editor.getByLabel('Expiry month (MM)').fill('02');
  await editor.getByLabel('Expiry year (YYYY)').fill('2030');
  await editor.getByLabel('Credit limit').fill('1000');
  await save();
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText(nickname);
  await btn('Anniversaries').click();
  await btn('Add birthday').click();
  await editor.getByLabel("Person's name").fill('Friend ' + id);
  await editor.getByLabel('Birthday (DD/MM)').fill('29/02');
  const image = await page.screenshot();
  await editor
    .locator('input[type=file]')
    .setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: image });
  await expect(editor.getByAltText('Preview attachment')).toBeVisible();
  await btn('Save birthday').click();
  await expect(page.getByText('Friend ' + id)).toBeVisible();
  await btn('Vehicles').click();
  await btn('Add vehicle').click();
  await editor.getByRole('radio', { name: 'Car', exact: true }).click();
  await editor.getByLabel('Vehicle name', { exact: true }).fill('Car ' + id);
  await expect(editor.getByLabel('Mileage')).toHaveAttribute('inputmode', 'numeric');
  await editor.getByLabel('Mileage').fill('2400');
  await save();
  await page
    .locator('details.records-card')
    .filter({ hasText: 'Car ' + id })
    .getByRole('button', { name: 'Add element to vehicle' })
    .click();
  await editor.getByLabel('Element name', { exact: true }).fill('Oil ' + id);
  await save();
  await expect(page.getByText('Oil ' + id)).toBeVisible();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
