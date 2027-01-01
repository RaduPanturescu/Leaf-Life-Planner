import { expect, test } from '@playwright/test';

for (const width of [1440, 375, 320]) {
  test(`list counts sit beside the page title at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (width === 320) {
      await page.addInitScript(() => localStorage.setItem('daymark-theme', 'dark'));
    }
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');

    for (const [name, count] of [
      ['To-do lists', '1 item'],
      ['Shopping', '1 list'],
      ['Anniversaries', '0 items'],
      ['Documents', '0 records'],
      ['Vehicles', '0 records'],
      ['Medication', '0 items'],
      ['Pets', '0 records']
    ]) {
      if (width < 768) await page.getByRole('button', { name: 'Menu' }).click();
      await page.getByRole('button', { name, exact: true }).click();
      const title = page.locator('#heading-title');
      const countElement = page.locator('#list-count');
      await expect(title).toHaveText(name);
      await expect(countElement).toHaveText(count);
      await expect(page.locator('#list-view h2').filter({ hasText: name })).toHaveCount(0);
      await expect(page.locator('.heading-title-row')).toContainText(count);
      const titleBox = (await title.boundingBox())!;
      const countBox = (await countElement.boundingBox())!;
      expect(await countElement.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)))
        .toBeLessThan(await title.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)));
      expect(countBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
      expect(countBox.y).toBeLessThan(titleBox.y + titleBox.height);
      expect(countBox.y + countBox.height).toBeGreaterThan(titleBox.y);
      expect(countBox.x + countBox.width).toBeLessThanOrEqual(width);
      const copyBox = (await page.locator('.heading-copy').boundingBox())!;
      const buttonBox = (await page.locator('#add-button').boundingBox())!;
      expect(
        buttonBox.x >= copyBox.x + copyBox.width ||
        buttonBox.y >= copyBox.y + copyBox.height ||
        buttonBox.x + buttonBox.width <= copyBox.x ||
        buttonBox.y + buttonBox.height <= copyBox.y
      ).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }

    if (width < 768) await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Budget', exact: true }).click();
    await expect(page.locator('#list-count')).toHaveCount(0);
  });
}

test('heading counts update without counting shopping rows or record activities', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const count = page.locator('#list-count');

  await button('To-do lists').click();
  await button('Add to-do').click();
  await dialog.getByLabel('Task name').fill('Another task');
  await button('Save Item').click();
  await expect(count).toHaveText('2 items');
  await button('Mark complete Another task').click();
  await expect(count).toHaveText('2 items');

  await button('Shopping').click();
  await button('Add shopping list').click();
  await dialog.getByLabel('Shopping list name').fill('New list');
  await dialog.getByLabel('Item', { exact: true }).fill('Bread');
  await dialog.getByRole('button', { name: '+ Add item' }).click();
  await dialog.getByLabel('Item', { exact: true }).last().fill('Milk');
  await button('Save list').click();
  await expect(count).toHaveText('2 lists');

  await button('Vehicles').click();
  await button('Add vehicle').click();
  await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
  await dialog.getByLabel('Vehicle name', { exact: true }).fill('My vehicle');
  await button('Save').click();
  await expect(count).toHaveText('1 record');
  await page.locator('.records-card').filter({ hasText: 'My vehicle' })
    .getByRole('button', { name: 'Add element to vehicle' }).click();
  await dialog.getByLabel('Element name').fill('Service');
  await button('Save').click();
  await expect(count).toHaveText('1 record');
});
