import { test, expect, type Locator, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

async function checkKeyboard(page: Page, field: Locator) {
  const dialog = page.getByRole('dialog');
  await expect(field).toHaveCSS('font-size', '16px');
  await field.focus();
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: 420 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(dialog).toHaveClass(/keyboard-visible/);
  await expect.poll(() => field.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const dialog = element.closest('dialog')!.getBoundingClientRect();
    return bounds.top >= dialog.top && bounds.bottom <= Math.min(dialog.bottom, 420);
  })).toBe(true);
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: window.innerHeight });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(dialog).not.toHaveClass(/keyboard-visible/);
}

test('mobile dialogs keep keyboard-focused fields visible without disabling zoom', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Shopping' }).click();
  await page.getByRole('button', { name: 'Add shopping list' }).click();
  const dialog = page.getByRole('dialog');
  const field = dialog.getByLabel('Category (optional)').last();
  await expect(field).toHaveCSS('font-size', '16px');
  expect(await page.locator('meta[name=viewport]').getAttribute('content')).not.toMatch(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\D|$)/i);

  for (let i = 0; i < 4; i++) await dialog.getByRole('button', { name: '+ Add item' }).click();
  await field.focus();
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: 420 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(dialog).toHaveClass(/keyboard-visible/);
  await expect.poll(async () => field.evaluate((element) => {
    const field = element.getBoundingClientRect();
    const dialog = element.closest('dialog')!.getBoundingClientRect();
    return field.top >= dialog.top && field.bottom <= Math.min(dialog.bottom, 420);
  })).toBe(true);

  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'scale', { configurable: true, value: 2 });
    viewport.dispatchEvent(new Event('scroll'));
  });
  await expect(dialog).not.toHaveClass(/keyboard-visible/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('calendar item textarea stays visible when the mobile keyboard opens', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Add to this day' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Event name')).toHaveCSS('font-size', '16px');
  await checkKeyboard(page, dialog.getByLabel('Details', { exact: true }));
});

test('budget editor fields stay visible when the mobile keyboard opens', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Budget', exact: true }).click();
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Card brand')).toHaveCSS('font-size', '16px');
  await expect(dialog.getByLabel('Expiry month')).toHaveAttribute('inputmode', 'numeric');
  await expect(dialog.getByLabel('Expiry year')).toHaveAttribute('inputmode', 'numeric');
  await expect(dialog.getByLabel('Outstanding debt')).toHaveAttribute('inputmode', 'decimal');
  await expect(dialog.getByLabel('Credit limit')).toHaveAttribute('inputmode', 'decimal');
  await checkKeyboard(page, dialog.getByLabel('Credit limit'));
});

test('loan wizard keeps fields visible across steps when the keyboard opens', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Loans & mortgage' }).click();
  await page.getByRole('button', { name: 'Add property or loan' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Loan/ }).click();
  const name = dialog.getByLabel('Loan name');
  await checkKeyboard(page, name);
  await name.fill('Mobile loan');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dialog.getByLabel('Loan principal (€)')).toHaveAttribute('inputmode', 'decimal');
  await checkKeyboard(page, dialog.getByLabel('Loan principal (€)'));
});

test('mobile transaction amounts request a decimal keypad', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Budget', exact: true }).click();
  await page.getByRole('button', { name: 'Add transaction', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const amount = dialog.getByLabel('Amount');
  await expect(amount).toHaveAttribute('inputmode', 'decimal');
  await dialog.getByLabel('Transaction name').fill('Mobile purchase');
  await amount.fill('12.34');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Mobile purchase')).toBeVisible();
});
