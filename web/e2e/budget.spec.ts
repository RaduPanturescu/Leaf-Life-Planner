import { test, expect } from '@playwright/test';
test('budget history, expandable feeds, card navigation and edit showcases', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  await expect(page.locator('.budget-chart-column')).toHaveCount(12);
  await button('Net worth').click();
  await button('Set starting value').click();
  await dialog.getByLabel('Starting net worth').fill('-150.99');
  await dialog.getByLabel('Starting date').fill('2025-12-01');
  await button('Save').click();
  const slider = page.getByRole('slider', { name: /Net worth history/ });
  await expect(slider).toBeVisible();
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', /1 December 2025: -€150.99/);
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuenow', (await slider.getAttribute('aria-valuemax'))!);
  const flip = page.locator('.budget-net-flip');
  await flip.click();
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  await button('Monthly flow').click();
  await expect(slider).toBeHidden();
  await button('Hide recent transactions').click();
  await expect(page.locator('.budget-recent-content')).toBeHidden();
  await button('Show recent transactions').click();
  for (const category of ['food', 'shopping', 'bills', 'leisure']) {
    await button('Add transaction').click();
    await dialog.getByLabel('Transaction name').fill('New ' + category);
    await dialog.getByLabel('Amount').fill('12.10');
    await dialog.getByLabel('Category').selectOption(category);
    await button('Save').click();
  }
  await expect(page.locator('.budget-category:visible')).toHaveCount(3);
  await button('Show all').click();
  expect(await page.locator('.budget-category:visible').count()).toBeGreaterThanOrEqual(4);
  await button('Show less').click();
  for (const name of ['Travel', 'Shopping']) {
    await button('Add card').click();
    await dialog.getByLabel('Card nickname').fill(name);
    await dialog.getByLabel('Card brand').selectOption('revolut');
    await dialog.getByLabel('Expiry month (MM)').fill('02');
    await dialog.getByLabel('Expiry year (YYYY)').fill('2028');
    await dialog.getByLabel('Credit limit').fill('1000');
    await dialog.getByLabel('Outstanding debt').fill('42.10');
    await button('Save').click();
  }
  const carousel = page.locator('.budget-cards-viewport');
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText('Shopping');
  await carousel.press('ArrowRight');
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText('Travel');
  await expect(page.locator('.budget-cards-summary')).toContainText('Available €957.90');
  await button('Previous credit card').click();
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText('Shopping');
  await page
    .locator('.budget-panel')
    .filter({ hasText: 'Credit cards' })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(dialog.getByRole('heading', { name: 'Shopping' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Expiry year (YYYY)')).toHaveValue('2028');
  await dialog.getByLabel('Card nickname').fill('Travel 123');
  await button('Save').click();
  await expect(dialog.getByRole('alert')).toContainText('nickname');
  await button('Cancel').click();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await carousel.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const { x, y, width, height } = (await carousel.boundingBox())!;
  await page.mouse.move(x + width * 0.75, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.25, y + height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText('Travel');
  await expect(carousel).not.toHaveClass(/is-transitioning/);
  await button('Show card 1: Shopping').click();
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText('Shopping');
  await page.screenshot({ path: '.wrangler/budget-mobile-card.png' });
  expect(errors).toEqual([]);
});
