import { test, expect } from '@playwright/test';

test('named shopping lists keep empty markers and toggle through the details panel', async ({
  page
}) => {
  const list = 'Groceries ' + Date.now();
  const dialog = page.getByRole('dialog');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const board = page.locator('.shopping-board').filter({ hasText: list });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await button('Shopping').click();
  await button('Add shopping list').click();
  await dialog.getByLabel('Shopping list name').fill(list);
  await dialog.getByLabel('Quantity').fill('2');
  await button('Save list').click();
  await expect(dialog.getByRole('alert')).toContainText('item name');
  await dialog.getByLabel('Item', { exact: true }).fill('Mango');
  await dialog.getByRole('button', { name: '+ Add item' }).click();
  await dialog.getByLabel('Item', { exact: true }).last().fill('Juice');
  await dialog.getByLabel('Quantity').last().fill('1 litre');
  await button('Save list').click();
  await expect(board).toContainText('2 left to pick up');
  await expect(board).toContainText('1 litre');
  await board.getByRole('button', { name: 'View Mango' }).click();
  await button('Mark complete').click();
  await expect(dialog.locator('.showcase-facts')).toContainText('Completed');
  await button('Edit').click();
  await dialog.getByLabel('Quantity').fill('6');
  await button('← Back to details').click();
  await expect(dialog.locator('.showcase-facts')).toContainText('Completed');
  await button('Edit').click();
  await expect(dialog.getByLabel('Quantity')).toHaveValue('6');
  await button('Save Item').click();
  await expect(board).toContainText('1 left to pick up');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Shopping').click();
  await expect(board.locator('.shopping-line.crossed')).toContainText('6');
  await button('Add shopping list').click();
  await dialog.getByLabel('Shopping list name').fill(list);
  await button('Save list').click();
  await expect(dialog.getByRole('alert')).toContainText('already exists');
  const empty = 'Empty ' + Date.now();
  await dialog.getByLabel('Shopping list name').fill(empty);
  await dialog.getByRole('button', { name: 'Remove item row' }).click();
  await button('Save list').click();
  const emptyBoard = page.locator('.shopping-board').filter({ hasText: empty });
  await expect(emptyBoard).toContainText('0 left to pick up');
  await emptyBoard.getByRole('button', { name: '+ Add item' }).click();
  await emptyBoard.getByLabel('Item', { exact: true }).fill('Tea');
  await emptyBoard.getByRole('button', { name: 'Add item', exact: true }).click();
  await emptyBoard.getByRole('button', { name: 'Done' }).click();
  await emptyBoard.getByRole('button', { name: 'View Tea' }).click();
  await dialog.locator('.showcase-delete').click({ delay: 1400 });
  await expect(emptyBoard).toContainText('0 left to pick up');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('shopping categories and inline rows persist with legacy uncategorized items', async ({ page }) => {
  const list = 'Market ' + Date.now();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const board = page.locator('.shopping-board').filter({ hasText: list });
  const dialog = page.getByRole('dialog');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await button('Shopping').click();
  await button('Add shopping list').click();
  await dialog.getByLabel('Shopping list name').fill(list);
  await dialog.getByLabel('Item', { exact: true }).fill('Bread');
  await dialog.getByRole('button', { name: '+ Add item' }).click();
  await dialog.getByLabel('Item', { exact: true }).last().fill('Apples');
  await dialog.getByLabel('Category (optional)').last().fill('Produce');
  await button('Save list').click();
  await expect(board.locator('.shopping-category h4')).toHaveText(['Produce']);
  await board.getByRole('button', { name: '+ Add category' }).click();
  await board.getByLabel('Category name').fill('Dairy');
  await board.getByRole('button', { name: 'Add category', exact: true }).click();
  await board.getByLabel('Item', { exact: true }).fill('Milk');
  await board.getByLabel('Quantity').fill('2');
  await board.getByRole('button', { name: 'Add item', exact: true }).click();
  await board.getByLabel('Item', { exact: true }).fill('Cheese');
  await board.getByRole('button', { name: 'Add item', exact: true }).click();
  await board.getByRole('button', { name: 'Done' }).click();
  await expect(board).toContainText('4 left to pick up');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Shopping').click();
  await expect(board.locator('.shopping-category h4')).toHaveText(['Dairy', 'Produce']);
  const dairy = board.locator('.shopping-category').filter({ hasText: 'Dairy' }).locator('+ ul');
  await expect(dairy).toContainText('Milk');
  await expect(dairy).toContainText('Cheese');
  await expect(board.locator('.shopping-category').filter({ hasText: 'Produce' }).locator('+ ul')).toContainText('Apples');
  await expect(board.locator('.shopping-items').first()).toContainText('Bread');
  await board.getByRole('button', { name: 'Cross off Milk' }).click();
  await expect(board).toContainText('3 left to pick up');
});

test('pet status and daily medication reminders survive a reload', async ({ page }) => {
  const id = Date.now();
  const name = 'Kitten ' + id;
  const medicine = 'Tablet ' + id;
  const dialog = page.getByRole('dialog');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const days = await page
    .locator('.calendar-day:not(.outside)')
    .evaluateAll((cells) => cells.map((c) => c.getAttribute('data-day')!));
  await button('Pets').click();
  await button('Add pet').click();
  await dialog.getByLabel('Pet name').fill(name);
  await dialog.getByLabel('Color').fill('Ginger');
  await dialog.getByLabel('Chipped').check();
  await button('Save').click();
  const record = page.locator('.records-card').filter({ hasText: name });
  await expect(record).toContainText('Ginger');
  await record.getByRole('button', { name: 'View pet info' }).click();
  await expect(dialog.locator('.showcase-fact').filter({ hasText: 'Chipped' })).toContainText('Yes');
  await expect(dialog.locator('.showcase-fact').filter({ hasText: 'Neutered' })).toContainText('No');
  await page.mouse.click(6, 6);
  await expect(dialog).toHaveCount(0);
  await button('Medication').click();
  await button('Add new').click();
  await dialog.getByLabel('Medication name').fill(medicine);
  await dialog.getByLabel('Start date').fill(days[1]);
  await dialog.getByLabel('End date').fill(days[0]);
  await button('Save medication').click();
  await expect(dialog.getByRole('alert')).toContainText('end date');
  await dialog.getByLabel('End date').fill(days[2]);
  await dialog.getByLabel('Doses per day').fill('2');
  await button('Save medication').click();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  for (const [index, date] of days.slice(0, 4).entries()) {
    await page.locator('[data-day="' + date + '"] .date-number').click();
    await expect(page.locator('.day-entry').filter({ hasText: medicine })).toHaveCount(
      index === 1 || index === 2 ? 1 : 0
    );
  }
  await button('Pets').click();
  await record.locator('summary').first().click();
  await expect(record).toContainText('Ginger');
});
