import { test, expect } from '@playwright/test';

test('mobile transaction amounts accept both decimal separators and retain cents', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const name = 'Decimal transaction ' + Date.now();
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await button('Menu').click();
  await button('Budget').click();
  const dashboard = page.locator('.budget-dashboard');
  const before = Number(await dashboard.getAttribute('data-expense'));
  await button('Add transaction').click();
  await dialog.getByLabel('Transaction name').fill(name);
  const amount = dialog.getByLabel('Amount (€)');
  await expect(amount).toHaveAttribute('inputmode', 'decimal');
  for (const invalid of ['', '-1', '1,234', '1.234', '1,2.3', '1,2,3', 'abc']) {
    await amount.fill(invalid);
    expect(await amount.evaluate((input: HTMLInputElement) => input.checkValidity()), invalid).toBe(false);
  }
  for (const invalid of ['0', '0,00', '1000000000,01']) {
    await amount.fill(invalid);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toContainText('valid amounts');
    await expect(dialog).toBeVisible();
  }
  await amount.fill('12,34');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(dashboard).toHaveAttribute('data-expense', String(before + 1234));
  const transaction = page.locator('.budget-transaction').filter({ hasText: name });
  if (await button('Show all recent transactions').isVisible()) {
    await button('Show all recent transactions').click();
  }
  await expect(transaction).toContainText('€12.34');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.locator('.save-errors')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Menu').click();
  await button('Budget').click();
  if (await button('Show all recent transactions').isVisible()) {
    await button('Show all recent transactions').click();
  }
  await expect(transaction).toContainText('€12.34');
  await transaction.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(amount).toHaveValue('12.34');
  await amount.fill('0.01');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(transaction).toContainText('€0.01');
  await expect(dashboard).toHaveAttribute('data-expense', String(before + 1));
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.locator('.save-errors')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Menu').click();
  await button('Budget').click();
  if (await button('Show all recent transactions').isVisible()) {
    await button('Show all recent transactions').click();
  }
  await expect(transaction).toContainText('€0.01');
  await transaction.getByRole('button', { name: 'Edit' }).click();
  page.once('dialog', (confirmation) => confirmation.accept());
  await dialog.locator('.showcase-delete').dispatchEvent('click');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.locator('.save-errors')).toHaveCount(0);
});

test('credit card charges and repayments update the ledger without double-counting transfers', async ({
  page
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  await button('Set starting value').click();
  await dialog.getByLabel('Starting net worth').fill('1000');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const dashboard = page.locator('.budget-dashboard');
  const expense = async () => Number(await dashboard.getAttribute('data-expense'));
  const worth = async () =>
    Number((await page.locator('.budget-net-back strong').innerText()).replace(/[^0-9.-]/g, ''));
  const beforeExpense = await expense();
  const beforeWorth = await worth();
  await button('Add card').click();
  await dialog.getByLabel('Card nickname').fill('Ledger card');
  await dialog.getByLabel('Expiry month (MM)').fill('02');
  await dialog.getByLabel('Expiry year (YYYY)').fill('2028');
  await dialog.getByLabel('Credit limit').fill('100');
  await dialog.getByLabel('Outstanding debt').fill('10');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €10.00');
  expect(await expense()).toBe(beforeExpense + 1000);
  expect(await worth()).toBeCloseTo(beforeWorth - 10);
  await button('Actions for Ledger card').click();
  await dialog.getByRole('button', { name: 'Add Charge' }).click();
  await dialog.getByLabel('Amount').fill('15');
  await dialog.getByRole('button', { name: 'Add Charge' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Available €75.00');
  expect(await expense()).toBe(beforeExpense + 2500);
  expect(await worth()).toBeCloseTo(beforeWorth - 25);
  await button('Actions for Ledger card').click();
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await dialog.getByRole('button', { name: 'Max' }).click();
  await expect(dialog.getByLabel('Amount')).toHaveValue('25.00');
  await dialog.getByLabel('Amount').fill('26');
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await expect(dialog.getByRole('alert')).toContainText('exceeds');
  await dialog.getByLabel('Amount').fill('7.25');
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €17.75');
  await expect(page.locator('.budget-recent-panel')).toContainText('Debt Repaid');
  await expect(page.locator('.budget-recent-panel')).toContainText('Transfer');
  expect(await expense()).toBe(beforeExpense + 2500);
  expect(await worth()).toBeCloseTo(beforeWorth - 25);
  const repayment = page.locator('.budget-transaction').filter({ hasText: 'Debt Repaid' }).first();
  await repayment.getByRole('button', { name: 'Edit' }).click();
  const dateInput = dialog.getByLabel('Date');
  const previousDate = await dateInput.inputValue();
  const editedDate = previousDate.slice(0, 8) + (previousDate.endsWith('-01') ? '02' : '01');
  await dateInput.fill(editedDate);
  await dialog.getByLabel('Amount').fill('8,50');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €16.50');
  await expect(repayment).toContainText('€8.50');
  await expect(repayment).toContainText(editedDate);
  expect(await worth()).toBeCloseTo(beforeWorth - 25);
  await button('Actions for Ledger card').click();
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await dialog.getByLabel('Amount').fill('1,25');
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €15.25');
  await button('Actions for Ledger card').click();
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await dialog.getByRole('button', { name: 'Max' }).click();
  await expect(dialog.getByLabel('Amount')).toHaveValue('15.25');
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €0.00');
  expect(await worth()).toBeCloseTo(beforeWorth - 25);
});

test('repayment Max is compact, aligned and highlighted across themes and sizes', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await page.goto('/?preview=1');
  await page.getByRole('button', { name: 'Budget', exact: true }).click();
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await dialog.getByLabel('Card nickname').fill('Max layout');
  await dialog.getByLabel('Expiry month (MM)').fill('02');
  await dialog.getByLabel('Expiry year (YYYY)').fill('2028');
  await dialog.getByLabel('Credit limit').fill('100');
  await dialog.getByLabel('Outstanding debt').fill('24.75');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Actions for Max layout' }).click();
  await dialog.getByRole('button', { name: 'Repay Debt', exact: true }).click();
  const amount = dialog.getByLabel('Amount');
  const max = dialog.getByRole('button', { name: 'Max', exact: true });
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const inputBox = await amount.boundingBox();
      const buttonBox = await max.boundingBox();
      expect(inputBox && buttonBox).toBeTruthy();
      expect(Math.abs(inputBox!.y - buttonBox!.y)).toBeLessThan(1);
      expect(Math.abs(inputBox!.height - buttonBox!.height)).toBeLessThan(1);
      expect(buttonBox!.x).toBeGreaterThanOrEqual(inputBox!.x + inputBox!.width);
      expect(buttonBox!.width).toBeLessThan(90);
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(width);
      await expect(max).toHaveCSS('color', theme === 'dark' ? 'rgb(164, 231, 208)' : 'rgb(23, 111, 91)');
    }
  }
  await max.click();
  await expect(amount).toHaveValue('24.75');
});

test('credit card actions persist with local bindings', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const name =
    'Ledger ' +
    Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  await button('Add card').click();
  await dialog.getByLabel('Card nickname').fill(name);
  await dialog.getByLabel('Expiry month (MM)').fill('02');
  await dialog.getByLabel('Expiry year (YYYY)').fill('2028');
  await dialog.getByLabel('Credit limit').fill('100');
  await dialog.getByLabel('Outstanding debt').fill('10');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(button('Actions for ' + name)).toBeVisible();
  await button('Actions for ' + name).click();
  await dialog.getByRole('button', { name: 'Add Charge' }).click();
  await dialog.getByLabel('Amount').fill('25');
  await dialog.getByRole('button', { name: 'Add Charge' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €35.00');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  await expect(button('Actions for ' + name)).toBeVisible();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €35.00');
  await button('Actions for ' + name).click();
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await dialog.getByLabel('Amount').fill('5');
  await dialog.getByRole('button', { name: 'Repay Debt' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €30.00');
  await expect(page.locator('.budget-recent-panel')).toContainText('Debt Repaid');
  const repayment = page.locator('.budget-transaction').filter({ hasText: 'Debt Repaid' }).filter({ hasText: name });
  if (await button('Show all recent transactions').isVisible())
    await button('Show all recent transactions').click();
  await repayment.getByRole('button', { name: 'Edit' }).click();
  const dateInput = dialog.getByLabel('Date');
  const previousDate = await dateInput.inputValue();
  const editedDate = previousDate.slice(0, 8) + (previousDate.endsWith('-01') ? '02' : '01');
  await dateInput.fill(editedDate);
  await dialog.getByLabel('Amount').fill('3,50');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €31.50');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  if (await button('Show all recent transactions').isVisible())
    await button('Show all recent transactions').click();
  await expect(repayment).toContainText('€3.50');
  await expect(repayment).toContainText(editedDate);
  await expect(page.locator('.budget-cards-summary')).toContainText('Outstanding debt €31.50');
});

test('budget history, expandable feeds, card navigation and edit showcases', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  const chartSwitch = page.getByRole('group', { name: 'Budget chart view' });
  await expect(chartSwitch.getByRole('button')).toHaveText(['Net worth', 'Monthly flow']);
  await expect(button('Net worth')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Set starting value')).toBeVisible();
  for (const tile of ['.budget-income', '.budget-spend']) {
    await expect(page.locator(tile)).not.toContainText('Selected month');
  }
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
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  await expect(flip).toHaveAccessibleName(/Total net worth/);
  await flip.click();
  await expect(flip).toHaveAttribute('aria-pressed', 'false');
  await expect(flip).toHaveAccessibleName(/Monthly net/);
  await flip.click();
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  await button('Monthly flow').click();
  await expect(button('Monthly flow')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.budget-chart-column:visible')).toHaveCount(12);
  await expect(slider).toBeHidden();
  for (const category of ['food', 'shopping', 'bills', 'leisure']) {
    await button('Add transaction').click();
    await dialog.getByLabel('Transaction name').fill('New ' + category);
    await dialog.getByLabel('Amount').fill('12.10');
    await dialog.getByLabel('Category', { exact: true }).selectOption(category);
    await button('Save').click();
  }
  const recentToggle = page.getByRole('button', { name: /recent transactions$/, exact: false });
  const categoryToggle = page
    .locator('.budget-panel')
    .filter({ hasText: 'Spending categories' })
    .locator('.budget-category-toggle');
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    for (const toggle of [recentToggle, categoryToggle]) {
      for (let state = 0; state < 2; state++) {
        await expect(toggle).toBeVisible();
        const alignment = await toggle.evaluate((element) => {
          const panel = element.parentElement!;
          const style = getComputedStyle(panel);
          return (
            panel.getBoundingClientRect().right -
            parseFloat(style.borderRightWidth) -
            parseFloat(style.paddingRight) -
            element.getBoundingClientRect().right
          );
        });
        expect(Math.abs(alignment)).toBeLessThan(1);
        await toggle.click();
      }
    }
  }
  await page.setViewportSize({ width: 1280, height: 812 });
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
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await button('Show card 1: Shopping').click();
  await expect(page.locator('.budget-cards-slide.is-active')).toContainText('Shopping');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.wrangler/budget-mobile-card.png' });
  expect(errors).toEqual([]);
});

test.describe('mobile credit card gestures', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

  test('swipes navigate cards while taps and vertical scrolling keep working', async ({ page }) => {
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Budget', exact: true }).click();
    const dialog = page.getByRole('dialog');
    for (const name of ['First', 'Second', 'Third']) {
      await page.getByRole('button', { name: 'Add card', exact: true }).click();
      await dialog.getByLabel('Card nickname').fill(name);
      await dialog.getByLabel('Expiry month (MM)').fill('02');
      await dialog.getByLabel('Expiry year (YYYY)').fill('2028');
      await dialog.getByLabel('Credit limit').fill('1000');
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    }

    const carousel = page.locator('.budget-cards-viewport');
    const active = page.locator('.budget-cards-slide.is-active');
    const track = carousel.locator('.budget-cards-track');
    const session = await page.context().newCDPSession(page);
    await carousel.scrollIntoViewIfNeeded();
    await expect(active).toContainText('Third');
    const debt = page.locator('.budget-cards-debt');
    await expect(debt).toContainText('Outstanding debt');
    for (const [theme, color] of [['light', 'rgb(174, 80, 93)'], ['dark', 'rgb(242, 158, 170)']]) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await expect(debt).toHaveCSS('color', color);
    }
    const box = (await carousel.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x: number, y: number) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }]
      });

    const initial = await track.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).m41);
    await touch('touchStart', x, y);
    await touch('touchMove', x - 12, y);
    await touch('touchMove', x - 80, y);
    const dragged = await track.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).m41);
    expect(dragged).toBeLessThan(initial - 50);
    await touch('touchEnd', x - 80, y);
    await expect(active).toContainText('Second');
    await expect(dialog).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await touch('touchStart', x, y);
    await touch('touchMove', x + 12, y);
    await touch('touchMove', x + 100, y);
    await touch('touchEnd', x + 100, y);
    await expect(active).toContainText('Third');
    await expect(dialog).toHaveCount(0);

    await touch('touchStart', x, y);
    await touch('touchMove', x - 12, y);
    await touch('touchEnd', x - 12, y);
    await expect(active).toContainText('Third');
    await expect(dialog).toHaveCount(0);

    await touch('touchStart', x, y);
    await touch('touchMove', x - 12, y);
    await touch('touchMove', x - 100, y);
    await touch('touchCancel', x - 100, y);
    await expect(active).toContainText('Third');
    expect(await track.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).m41)).toBeCloseTo(initial, 0);

    const beforeScroll = await page.evaluate(() => window.scrollY);
    await touch('touchStart', x, y);
    await touch('touchMove', x, y + 100);
    await touch('touchMove', x, y + 150);
    await touch('touchEnd', x, y + 150);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(beforeScroll);
    await expect(active).toContainText('Third');

    await page.getByRole('button', { name: 'Actions for Third' }).tap();
    await expect(dialog.getByRole('heading', { name: 'Third' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Show card 3: First' }).click();
    await expect(active).toContainText('First');
  });
});

test('custom categories persist and recent transactions expand only when needed', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const recent = page.locator('.budget-recent-panel');
  const spending = page.locator('.budget-panel').filter({ hasText: 'Spending categories' });
  const month = `${3000 + Math.floor(Math.random() * 6000)}-04`;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  for (let i = 1; i <= 4; i++) {
    await button('Add transaction').click();
    await dialog.getByLabel('Transaction name').fill('Category test ' + i);
    await dialog.getByLabel('Amount').fill('12.10');
    await dialog.getByLabel('Date', { exact: true }).fill(`${month}-0${i}`);
    if (i === 1) {
      await dialog.getByLabel('Category', { exact: true }).selectOption('other');
      await dialog.getByLabel('Custom category').fill('Books');
    } else {
      await dialog.getByLabel('Category', { exact: true }).selectOption('food');
    }
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(recent.locator('.budget-transaction')).toHaveCount(Math.min(i, 3));
    await expect(button('Show all recent transactions')).toHaveCount(i > 3 ? 1 : 0);
  }
  await button('Show all recent transactions').click();
  await expect(recent.locator('.budget-transaction')).toHaveCount(4);
  await expect(recent).toContainText('Books');
  await expect(spending).toContainText('Books');
  await recent
    .locator('.budget-transaction')
    .filter({ hasText: 'Category test 1' })
    .getByRole('button', { name: 'Edit' })
    .click();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue('other');
  await expect(dialog.getByLabel('Custom category')).toHaveValue('Books');
  await expect(
    dialog.getByLabel('Category', { exact: true }).locator('option', { hasText: 'Books' })
  ).toHaveCount(0);
  await dialog.getByLabel('Custom category').fill('Hobbies');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(spending).toContainText('Hobbies');
  await expect(spending).not.toContainText('Books');
  await button('Show less recent transactions').click();
  await expect(recent.locator('.budget-transaction')).toHaveCount(3);
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.locator('.save-errors')).toHaveCount(0);
  await expect(spending).toContainText('Hobbies');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  // The selected month is not persisted; the dashboard defaults to today after reload.
  await button('Add transaction').click();
  await dialog.getByLabel('Transaction name').fill('Month selector');
  await dialog.getByLabel('Amount').fill('1');
  await dialog.getByLabel('Date', { exact: true }).fill(`${month}-05`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(spending).toContainText('Hobbies');
  await button('Show all recent transactions').click();
  await expect(recent).toContainText('Hobbies');
  for (const name of ['Month selector', ...[1, 2, 3, 4].map((i) => 'Category test ' + i)]) {
    await recent
      .locator('.budget-transaction')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Edit' })
      .click();
    page.once('dialog', (confirmation) => confirmation.accept());
    await dialog.locator('.showcase-delete').dispatchEvent('click');
    await expect(dialog).toBeHidden();
  }
  await expect(recent.locator('.budget-transaction')).toHaveCount(0);
  await expect(button('Show all recent transactions')).toHaveCount(0);
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.locator('.save-errors')).toHaveCount(0);
});
