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
  await emptyBoard.getByRole('button', { name: 'Add item to ' + empty }).click();
  await emptyBoard.getByLabel('Item', { exact: true }).fill('Tea');
  await emptyBoard.getByRole('button', { name: 'Add item', exact: true }).click();
  await emptyBoard.getByRole('button', { name: 'Done' }).click();
  await emptyBoard.getByRole('button', { name: 'View Tea' }).click();
  await dialog.locator('.showcase-delete').click({ delay: 1400 });
  await expect(emptyBoard).toContainText('0 left to pick up');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('shopping search keeps whole lists and bottom controls work on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const id = Date.now();
  const first = 'Search market ' + id;
  const second = 'Search bakery ' + id;
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await button('Menu').click();
  await button('Shopping').click();
  for (const [name, title, category] of [[first, 'Papaya', 'Fruit'], [second, 'Baguette', 'Bread']]) {
    await button('Add shopping list').click();
    await dialog.getByLabel('Shopping list name').fill(name);
    await dialog.getByLabel('Item', { exact: true }).fill(title);
    await dialog.getByLabel('Category (optional)').fill(category);
    await button('Save list').click();
  }
  const board = page.locator('.shopping-board').filter({ hasText: first });
  const plus = board.getByRole('button', { name: 'Add item to ' + first });
  const clear = board.getByRole('button', { name: 'Hold to delete ' + first + ' and its items, or activate for a confirmation prompt' });
  await expect(board).toHaveCSS('background-color', 'rgb(44, 42, 34)');
  await expect(board).toHaveCSS('border-top-width', '1px');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await expect(board).toHaveCSS('background-color', 'rgb(255, 252, 239)');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await expect(board.locator('.shopping-board-header').getByRole('button', { name: /Add item|delete/i })).toHaveCount(0);
  await expect(board.locator('.shopping-board-footer')).toContainText('Hold to delete all');
  await plus.click();
  await expect(board.getByLabel('Item', { exact: true })).toBeFocused();
  await board.getByLabel('Item', { exact: true }).fill('Pears');
  await board.getByRole('button', { name: 'Add item', exact: true }).click();
  await board.getByRole('button', { name: 'Done' }).click();
  await expect(plus).toBeFocused();
  const search = page.getByRole('searchbox', { name: 'Search shopping lists' });
  await search.fill('papa');
  await expect(board).toBeVisible();
  await expect(board).toContainText('Pears');
  await expect(page.locator('.shopping-board').filter({ hasText: second })).toHaveCount(0);
  await search.fill('fruit');
  await expect(board).toBeVisible();
  await search.fill('nothing-matches-' + id);
  await expect(page.getByRole('status').filter({ hasText: 'No matching shopping lists' })).toBeVisible();
  await search.fill(first.toUpperCase());
  await clear.click();
  await expect(board).toBeVisible();
  page.once('dialog', (prompt) => prompt.dismiss());
  await clear.evaluate((element: HTMLButtonElement) => element.click());
  await expect(board).toBeVisible();
  await clear.focus();
  await page.keyboard.down('Space');
  await page.waitForTimeout(1400);
  await page.keyboard.up('Space');
  await expect(board).toHaveCount(0);
  await search.fill('');
  await expect(page.locator('.shopping-board').filter({ hasText: second })).toBeVisible();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Menu').click();
  await button('Shopping').click();
  await expect(board).toHaveCount(0);
  await expect(page.locator('.shopping-board').filter({ hasText: second })).toBeVisible();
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

test('vehicle information shows the four requested facts without removing editable registration', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Vehicles', exact: true }).click();
  await page.getByRole('button', { name: 'Add vehicle' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
  await dialog.getByLabel('Vehicle name', { exact: true }).fill('My car');
  await dialog.getByLabel('Brand').fill('Peugeot');
  await dialog.getByLabel('Model').fill('206');
  await dialog.getByLabel('Year').fill('2025');
  await dialog.getByLabel('Mileage').fill('26000');
  await dialog.getByLabel('Registration').fill('ABC123');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const record = page.locator('.records-card').filter({ hasText: 'My car' });
  await record.getByRole('button', { name: 'View vehicle info' }).click();
  const facts = dialog.locator('.showcase-fact');
  await expect(facts.locator('dt')).toHaveText(['Brand', 'Model', 'Year', 'Mileage']);
  await expect(facts.locator('dd')).toHaveText(['Peugeot', '206', '2025', '26000']);
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Registration')).toHaveValue('ABC123');
});

test('vehicle wizard saves types, shows matching icons and lets older records be classified', async ({ page }) => {
  const suffix = Date.now();
  const legacy = `Unclassified vehicle ${suffix}`;
  const car = `City car ${suffix}`;
  const motorcycle = `Scooter ${suffix}`;
  const dialog = page.getByRole('dialog');
  const accountRequest = page.waitForRequest((request) => request.url().includes('/overdue-prompts?'));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const account = (await accountRequest).headers()['x-leaf-account'];
  expect(account).toBeTruthy();
  const created = await page.evaluate(async ({ title, account }) => {
    const form = new FormData();
    form.set('command', JSON.stringify({
      op: 'save', item: { kind: 'vehicle', title, date: null, priority: 'low',
        completed: false, notes: '', details: { entity_type: 'record', vehicle: title } }, keep: []
    }));
    return (await fetch('/action', { method: 'POST', body: form, headers: { 'x-leaf-account': account } })).ok;
  }, { title: legacy, account });
  expect(created).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Vehicles', exact: true }).click();
  const legacyCard = page.locator('.records-card').filter({ hasText: legacy });
  await expect(legacyCard.locator('.records-summary .vehicle-icon')).toHaveCount(0);

  await page.getByRole('button', { name: 'Add vehicle' }).click();
  await expect(dialog.getByText('Step 1 of 2')).toBeVisible();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose a vehicle type.');
  await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
  await expect(dialog.getByText('Step 2 of 2')).toBeVisible();
  await dialog.getByLabel('Vehicle name', { exact: true }).fill(car);
  await dialog.getByLabel('Brand').fill('Example');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
  await expect(dialog.getByLabel('Vehicle name', { exact: true })).toHaveValue(car);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();

  await page.getByRole('button', { name: 'Add vehicle' }).click();
  await dialog.getByRole('radio', { name: 'Motorcycle / scooter' }).click();
  await dialog.getByLabel('Vehicle name', { exact: true }).fill(motorcycle);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Vehicles', exact: true }).click();
  const carCard = page.locator('.records-card').filter({ hasText: car });
  const motorcycleCard = page.locator('.records-card').filter({ hasText: motorcycle });
  await expect(carCard.locator('summary').first().getByRole('img', { name: 'Car' })).toBeVisible();
  await expect(motorcycleCard.locator('summary').first().getByRole('img', { name: 'Motorcycle or scooter' })).toBeVisible();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      for (const card of [carCard, motorcycleCard]) {
        const summary = card.locator('summary').first();
        const icon = await summary.locator('.vehicle-icon').boundingBox();
        const name = await summary.locator('strong').boundingBox();
        expect(icon && name && icon.x + icon.width <= name.x).toBe(true);
      }
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  if (!(await legacyCard.evaluate((element: HTMLDetailsElement) => element.open)))
    await legacyCard.locator('summary').first().click();
  await legacyCard.getByRole('button', { name: 'View vehicle info' }).click();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Vehicle type')).toHaveValue('');
  await dialog.getByLabel('Vehicle type').selectOption('motorcycle');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(legacyCard.locator('summary').first().getByRole('img', { name: 'Motorcycle or scooter' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Vehicles', exact: true }).click();
  await expect(legacyCard.locator('summary').first().getByRole('img', { name: 'Motorcycle or scooter' })).toBeVisible();
});

test('pet birthdays appear annually in the calendar without adding an anniversary', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 1, 28, 12));
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('Pets').click();
  await button('Add pet').click();
  await dialog.getByLabel('Pet name').fill('Birthday pet');
  await dialog.getByLabel('Breed').fill('Tabby');
  await dialog.getByLabel('Color').fill('Black');
  await dialog.getByLabel('Birthday').fill('2024-02-29');
  await dialog.getByLabel('Chipped').check();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const record = page.locator('.records-card').filter({ hasText: 'Birthday pet' });
  await record.getByRole('button', { name: 'View pet info' }).click();
  const facts = dialog.locator('.showcase-fact');
  await expect(facts.locator('dt')).toHaveText(['Breed', 'Color', 'Birthday', 'Neutered', 'Chipped']);
  await expect(facts.locator('dd')).toHaveText(['Tabby', 'Black', '29 February 2024', 'No', 'Yes']);
  await dialog.getByRole('button', { name: 'Close details' }).click();
  await button('Anniversaries').click();
  await expect(page.locator('.birthday-person')).toHaveCount(0);
  await button('Overview').click();
  const cell = page.locator('.calendar-day[data-day="2026-02-28"]');
  const chip = cell.getByRole('button', { name: "Birthday pet's birthday", exact: true });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveClass(/anniversary/);
  await expect(chip.locator('.birthday-cake')).toBeVisible();
  await expect(chip).not.toHaveClass(/movable/);
  await chip.click();
  await expect(page.getByRole('dialog', { name: 'Birthday pet' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Birthday pet' }).getByRole('button', { name: 'Close details' }).click();
  await cell.locator('.date-number').click();
  const panel = page.getByRole('dialog', { name: 'Day details' });
  const entry = panel.locator('.day-entry').filter({ hasText: "Birthday pet's birthday" });
  await expect(entry).toBeVisible();
  await expect(entry.locator('.day-check-spacer')).toHaveText('🎂');
  await expect(entry.locator('[data-toggle]')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Anniversaries' }).click();
  await expect(entry).toHaveCount(0);
  await expect(chip).toHaveCount(0);
  await panel.getByRole('button', { name: 'Anniversaries' }).click();
  await entry.getByRole('button').click();
  const petDetails = page.getByRole('dialog', { name: 'Birthday pet' });
  await expect(petDetails).toBeVisible();
  await petDetails.getByRole('button', { name: 'Edit', exact: true }).click();
  const petEditor = page.locator('.records-dialog');
  await petEditor.getByLabel('Birthday', { exact: true }).fill('2024-03-01');
  await petEditor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(entry).toHaveCount(0);
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(entry).toBeVisible();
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
  await expect(dialog.getByLabel('Doses per day')).toHaveAttribute('inputmode', 'numeric');
  await dialog.getByLabel('Doses per day').fill('2');
  await button('Save medication').click();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  for (const [index, date] of days.slice(0, 4).entries()) {
    await page.locator('[data-day="' + date + '"] .date-number').click();
    await expect(page.locator('.day-card .day-entry').filter({ hasText: medicine })).toHaveCount(
      index === 1 || index === 2 ? 1 : 0
    );
    await page.getByRole('dialog', { name: 'Day details' }).getByRole('button', { name: 'Close day details' }).click();
  }
  await button('Pets').click();
  await record.locator('summary').first().click();
  await expect(record).toContainText('Ginger');
});
