import { expect, test } from '@playwright/test';

test('tasks and birthdays filter incrementally without saving search state', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('To-do lists').click();
  for (const name of ['Amber task', 'Blue task']) {
    await button('Add to-do').click();
    await dialog.getByLabel('Task name').fill(name);
    await dialog.getByRole('button', { name: 'Save Item' }).click();
  }
  await button('Mark complete Blue task').click();
  const search = page.getByRole('searchbox', { name: 'Search tasks' });
  let writes = 0;
  page.on('request', (request) => { if (request.method() !== 'GET') writes++; });
  await search.fill('BL');
  await expect(page.getByRole('button', { name: 'View Blue task' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'View Amber task' })).toHaveCount(0);
  await expect(page.locator('.todo-completed')).toHaveAttribute('open');
  await search.fill('no matching task');
  await expect(page.locator('#list-items [role=status]')).toContainText('No matching tasks');
  await search.clear();
  await expect(page.getByRole('button', { name: 'View Amber task' })).toBeVisible();
  await expect(page.locator('.todo-completed')).not.toHaveAttribute('open');
  expect(writes).toBe(0);

  await button('Anniversaries').click();
  for (const [name, date] of [['Alice', '01/05'], ['Bob', '02/06']]) {
    await button('Add birthday').click();
    await dialog.getByLabel("Person's name").fill(name);
    await dialog.getByLabel('Birthday (DD/MM)').fill(date);
    await dialog.getByRole('button', { name: 'Save birthday' }).click();
  }
  const birthdays = page.getByRole('searchbox', { name: 'Search birthdays' });
  await birthdays.fill('JUNE');
  await expect(page.locator('.birthday-person')).toHaveCount(1);
  await expect(page.locator('.birthday-person')).toContainText('Bob');
  await birthdays.fill('absent');
  await expect(page.locator('#list-items [role=status]')).toContainText('No matching birthdays');
  await birthdays.clear();
  await expect(page.locator('.birthday-person')).toHaveCount(2);
});

test('life admin searches displayed facts and linked activities', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('Vehicles').click();
  await button('Add vehicle').click();
  await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
  await dialog.getByLabel('Vehicle name', { exact: true }).fill('Family car');
  await dialog.getByLabel('Brand').fill('Peugeot');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const car = page.locator('.records-card').filter({ hasText: 'Family car' });
  await car.getByRole('button', { name: 'Add element to vehicle' }).click();
  await dialog.getByLabel('Element name').fill('Oil service');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const vehicleSearch = page.getByRole('searchbox', { name: 'Search vehicles' });
  await vehicleSearch.fill('PEUGEOT');
  await expect(car).toBeVisible();
  await vehicleSearch.fill('SERVICE');
  await expect(car.getByText('Oil service')).toBeVisible();
  await vehicleSearch.fill('nothing');
  await expect(page.locator('#list-items [role=status]')).toContainText('No matching records');
  await vehicleSearch.clear();
  await expect(car).toBeVisible();

  await button('Pets').click();
  await button('Add pet').click();
  await dialog.getByLabel('Pet name').fill('Mochi');
  await dialog.getByLabel('Breed').fill('Tabby');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search pets' }).fill('TABBY');
  await expect(page.locator('.records-card')).toContainText(['Mochi']);

  await button('Documents').click();
  await button('Add document').click();
  await dialog.getByLabel('Document name').fill('Passport');
  await dialog.getByLabel('Reference').fill('XY-123');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search documents' }).fill('xy-123');
  await expect(page.locator('.records-card')).toContainText(['Passport']);

  await button('Medication').click();
  await button('Add new').click();
  await dialog.getByLabel('Medication name').fill('Vitamin D');
  await dialog.getByLabel('Start date').fill('2026-01-01');
  await dialog.getByLabel('Doses per day').fill('2');
  await dialog.getByRole('button', { name: 'Save medication' }).click();
  const medicines = page.getByRole('searchbox', { name: 'Search medication' });
  await medicines.fill('VITAMIN');
  await expect(page.locator('.medication-list .list-entry')).toContainText(['Vitamin D']);
  await medicines.fill('absent');
  await expect(page.locator('#list-items [role=status]')).toContainText('No matching medication');
  await medicines.clear();
  await expect(page.locator('.medication-list .list-entry')).toHaveCount(1);
});

test('search remains usable on mobile in dark mode with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'To-do lists', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search tasks' }).fill('none');
  await expect(page.locator('#list-items [role=status]')).toContainText('No matching tasks');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('record search restores parent and past expansion after rapid search changes', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('Vehicles').click();
  for (const name of ['Open car', 'Closed car']) {
    await button('Add vehicle').click();
    await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
    await dialog.getByLabel('Vehicle name', { exact: true }).fill(name);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  }
  const open = page.locator('.records-card').filter({ hasText: 'Open car' });
  const closed = page.locator('.records-card').filter({ hasText: 'Closed car' });
  for (const card of [open, closed]) {
    if (!(await card.evaluate((element: HTMLDetailsElement) => element.open)))
      await card.locator('summary').first().click();
  }
  await open.locator('.records-past > summary').click();
  await expect(open.locator('.records-past')).toHaveAttribute('open');
  await expect(closed.locator('.records-past')).not.toHaveAttribute('open');
  await closed.locator('summary').first().click();
  await expect(closed).not.toHaveAttribute('open');

  const search = page.getByRole('searchbox', { name: 'Search vehicles' });
  await search.fill('car');
  await expect(open.locator('.records-past')).toHaveAttribute('open');
  await expect(closed).toHaveAttribute('open');
  await expect(closed.locator('.records-past')).toHaveAttribute('open');
  await closed.locator('summary').first().click();
  await search.fill('no result');
  await search.clear();
  await expect(open).toHaveAttribute('open');
  await expect(open.locator('.records-past')).toHaveAttribute('open');
  await expect(closed).not.toHaveAttribute('open');
  await closed.evaluate((element: HTMLDetailsElement) => {
    element.open = true;
    element.dispatchEvent(new Event('toggle'));
    element.open = false;
  });
  await expect(closed).not.toHaveAttribute('open');
  await closed.locator('summary').first().click();
  await expect(closed.locator('.records-past')).not.toHaveAttribute('open');
  await closed.locator('.records-past').evaluate((element: HTMLDetailsElement) => {
    element.open = true;
    element.dispatchEvent(new Event('toggle'));
    element.open = false;
  });
  await expect(closed.locator('.records-past')).not.toHaveAttribute('open');

  await search.fill('car');
  await search.clear();
  await expect(open).toHaveAttribute('open');
  await expect(open.locator('.records-past')).toHaveAttribute('open');
  await expect(closed).toHaveAttribute('open');
  await expect(closed.locator('.records-past')).not.toHaveAttribute('open');
  await closed.locator('.records-past > summary').focus();
  await page.keyboard.press('Space');
  await expect(closed.locator('.records-past')).toHaveAttribute('open');
  await page.keyboard.press('Enter');
  await expect(closed.locator('.records-past')).not.toHaveAttribute('open');
  await closed.locator('summary').first().focus();
  await page.keyboard.press('Enter');
  await expect(closed).not.toHaveAttribute('open');
  await page.keyboard.press('Enter');
  await expect(closed).toHaveAttribute('open');
});

test('completed task expansion survives search changes and delayed toggle events', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('To-do lists').click();
  await button('Add to-do').click();
  await dialog.getByLabel('Task name').fill('Completed task');
  await dialog.getByRole('button', { name: 'Save Item' }).click();
  await button('Mark complete Completed task').click();
  const completed = page.locator('.todo-completed');
  const search = page.getByRole('searchbox', { name: 'Search tasks' });
  await expect(completed).not.toHaveAttribute('open');
  await search.fill('completed task');
  await expect(completed).toHaveAttribute('open');
  await completed.locator('summary').click();
  await search.fill('no matching task');
  await search.clear();
  await expect(completed).not.toHaveAttribute('open');
  await completed.evaluate((element: HTMLDetailsElement) => {
    element.open = true;
    element.dispatchEvent(new Event('toggle'));
    element.open = false;
  });
  await expect(completed).not.toHaveAttribute('open');

  await completed.locator('summary').click();
  await expect(completed).toHaveAttribute('open');
  await search.fill('completed task');
  await completed.locator('summary').click();
  await search.fill('no matching task');
  await search.clear();
  await expect(completed).toHaveAttribute('open');
  await expect(button('Mark incomplete Completed task')).toBeVisible();
  await completed.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(completed).not.toHaveAttribute('open');
  await page.keyboard.press('Space');
  await expect(completed).toHaveAttribute('open');
});
