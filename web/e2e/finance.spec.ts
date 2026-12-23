import { test, expect } from '@playwright/test';

test('monthly flow and saved loan analysis on desktop and phone', async ({ page }) => {
  const id = 'Apartment ' + Date.now();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('dialog');
  const loan = page.getByRole('article', { name: id });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  await expect(button('Net worth')).toHaveAttribute('aria-pressed', 'true');
  await button('Monthly flow').click();
  for (const n of [6, 3, 12]) {
    await button('Show ' + n + ' months').click();
    await expect(page.locator('.budget-chart-column')).toHaveCount(n);
  }
  await button('Show net series').click();
  await expect(page.locator('.budget-net-line')).not.toHaveClass(/is-hidden/);
  await button('Hide net series').click();
  await expect(page.locator('.budget-net-line')).toHaveClass(/is-hidden/);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.wrangler/budget-mobile.png' });
  await page.setViewportSize({ width: 1320, height: 950 });
  await button('Loans & mortgage').click();
  await button('Add property or loan').click();
  const next = () => button('Next').click();
  await editor.getByRole('radio', { name: /Mortgage/ }).click();
  await editor.getByLabel('Loan name').fill(id);
  await next();
  await editor.getByLabel('Purchase price').fill('250000');
  await next();
  await editor.getByLabel('Down payment').fill('50000');
  await next();
  await editor.getByLabel('Annual interest rate').fill('4.5');
  await expect(editor.getByLabel('Annual interest rate')).toHaveAttribute('inputmode', 'decimal');
  await next();
  await expect(editor.getByLabel('Term (years)')).toHaveAttribute('inputmode', 'numeric');
  await next();
  await next();
  await editor.getByLabel('First payment date').fill('2026-01-31');
  await next();
  await editor.getByLabel('Payment day each month').fill('31');
  await next();
  await editor.getByLabel('Expected monthly rent').fill('2200');
  await editor.getByLabel('Annual property tax').fill('2400');
  await next();
  await editor.getByLabel('Payments already made').fill('4');
  await next();
  await button('Save analysis').click();
  await expect(loan).toBeVisible();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Loans & mortgage').click();
  await expect(loan.getByText('4 of 360 paid')).toBeVisible();
  await expect(loan.getByRole('button', { name: 'Full loan' })).toHaveAttribute('aria-pressed', 'true');
  await expect(loan.locator('.loan-chart-caption')).toHaveCount(0);
  await loan.locator('.loan-donut-interest').focus();
  await expect(loan.locator('.loan-donut-center > span')).toHaveText('Interest');
  await loan.getByRole('button', { name: 'Next payment' }).click();
  await expect(loan.locator('.loan-chart-caption')).toContainText('installment 5');
  await page.screenshot({ path: '.wrangler/loans.png' });
  await button('Dark mode').click();
  await loan.getByText('Rental analysis').click();
  await expect(loan.getByText('10.56%')).toBeVisible();
  await loan.getByText('Payment schedule · 360').click();
  await expect(loan.locator('tbody tr')).toHaveCount(360);
  await expect(loan.locator('tbody tr').nth(1)).toContainText('28 Feb 2026');
  await expect(loan.locator('tbody tr').last().locator('td').last()).toHaveText('€0.00');
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.wrangler/loan-mobile.png' });
  await loan.getByRole('button', { name: 'Edit' }).click();
  await editor.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editor.getByLabel('Monthly extra principal')).toHaveAttribute('inputmode', 'decimal');
  await expect(editor.getByLabel('Payments already made')).toHaveAttribute('inputmode', 'numeric');
  await editor.getByLabel('Monthly extra principal').fill('200');
  await button('Save analysis').click();
  await expect(editor.getByRole('alert')).toContainText('Loan terms cannot be changed');
  await editor.getByLabel('Monthly extra principal').fill('0');
  await editor.getByLabel('Payments already made').fill('5');
  await button('Save analysis').click();
  await expect(editor).toBeHidden();
  await expect(loan.getByText('5 of 360 paid')).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await loan.getByRole('button', { name: /Hold to delete/ }).dispatchEvent('click', { detail: 0 });
  await expect(loan).toHaveCount(0);
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(page.locator('.save-errors')).toHaveCount(0);
});

test('preview loans keep explicit calendar progress on this device', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const next = () => button('Next').click();
  const editor = page.getByRole('dialog');
  const id = 'Preview loan';
  const loan = page.getByRole('article', { name: id });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = await page.evaluate(() =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  );
  await button('Loans & mortgage').click();
  await button('Add property or loan').click();
  await editor.getByRole('radio', { name: /Personal or other/ }).click();
  await editor.getByLabel('Loan name').fill(id);
  await next();
  await editor.getByLabel('Loan principal').fill('1200');
  await next();
  await editor.getByLabel('Annual interest rate').fill('0');
  await next();
  await editor.getByLabel('Term (years)').fill('1');
  await next();
  await next();
  await editor.getByLabel('First payment date').fill(today);
  await next();
  await next();
  await button('Skip').click();
  await button('Skip').click();
  await expect(loan.getByText('0 of 12 paid')).toBeVisible();
  const due = loan.getByRole('button', { name: 'Review payment due today: ' + id });
  await expect(due).toBeVisible();
  expect(await due.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe(
    'loan-due-orbit'
  );
  await due.click();
  await expect(editor.getByRole('button', { name: 'Mark paid' })).toBeEnabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await button('Overview').click();
  await page.locator('.day-entry .item-content').filter({ hasText: id }).click();
  await editor.getByRole('button', { name: 'Mark paid' }).click();
  await expect(editor).toBeHidden();
  await button('Loans & mortgage').click();
  await expect(due).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Loans & mortgage').click();
  await expect(loan.getByText('1 of 12 paid')).toBeVisible();
  await expect(due).toHaveCount(0);
});

test('a mortgage due today opens the shared payment dialog and respects reduced motion', async ({
  page
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = await page.evaluate(() =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  );
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('Menu').click();
  await button('Loans & mortgage').click();
  await button('Add property or loan').click();
  await dialog.getByRole('radio', { name: /Mortgage/ }).click();
  await dialog.getByLabel('Loan name').fill('Due mortgage');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByLabel('Purchase price').fill('150000');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByLabel('Annual interest rate').fill('4');
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByLabel('First payment date').fill(today);
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByLabel('Payment day each month').fill(String(Number(today.slice(-2))));
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
  const loan = page.getByRole('article', { name: 'Due mortgage' });
  const due = loan.getByRole('button', { name: 'Review payment due today: Due mortgage' });
  await expect(due).toBeVisible();
  await expect(due).toHaveCSS('animation-name', 'none');
  expect(await due.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe(
    'none'
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await due.click();
  await dialog.getByRole('button', { name: 'Mark paid' }).click();
  await expect(dialog).toBeHidden();
  await expect(due).toHaveCount(0);
  await expect(loan.getByText('1 of 360 paid')).toBeVisible();
  await button('Menu').click();
  await button('Overview').click();
  await expect(page.locator('.day-entry').filter({ hasText: 'Due mortgage' })).toContainText('Paid');
});

test('a due-today reminder cannot bypass an earlier unpaid installment', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const { previous, paymentDay } = await page.evaluate(() => {
    const now = new Date();
    const day = now.getDate();
    const last = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    const date = new Date(now.getFullYear(), now.getMonth() - 1, Math.min(day, last));
    const previous = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
    return { previous, paymentDay: String(day) };
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('Loans & mortgage').click();
  await button('Add property or loan').click();
  await dialog.getByRole('radio', { name: /Personal or other/ }).click();
  await dialog.getByLabel('Loan name').fill('Earlier installment');
  await button('Next').click();
  await dialog.getByLabel('Loan principal').fill('1200');
  await button('Next').click();
  await dialog.getByLabel('Annual interest rate').fill('0');
  await button('Next').click();
  await dialog.getByLabel('Term (years)').fill('1');
  await button('Next').click();
  await button('Next').click();
  await dialog.getByLabel('First payment date').fill(previous);
  await button('Next').click();
  await dialog.getByLabel('Payment day each month').fill(paymentDay);
  await button('Next').click();
  await button('Skip').click();
  await button('Skip').click();
  await button('Review payment due today: Earlier installment').click();
  await expect(dialog.getByRole('button', { name: 'Mark paid' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Mark paid' })).toHaveAttribute(
    'title',
    'Complete earlier installments first.'
  );
});
