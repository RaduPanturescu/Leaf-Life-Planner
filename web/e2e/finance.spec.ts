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
  const progress = loan.locator('.loan-main-progress');
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const principal = progress.locator('.loan-metric').first();
      const amount = (await principal.locator('strong').boundingBox())!;
      const percentage = (await principal.locator('small').boundingBox())!;
      const balance = (await progress.locator('.loan-metric').last().locator('strong').boundingBox())!;
      const row = (await progress.boundingBox())!;
      expect(percentage.x).toBeGreaterThanOrEqual(amount.x + amount.width);
      expect(Math.abs(percentage.y + percentage.height - amount.y - amount.height)).toBeLessThan(5);
      expect(Math.abs(balance.x + balance.width - row.x - row.width)).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 1280, height: 812 });
  const due = loan.getByRole('button', { name: 'Review payment due today: ' + id });
  await expect(due).toBeVisible();
  expect(await due.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe(
    'loan-due-orbit'
  );
  await due.click();
  await expect(editor.getByRole('button', { name: 'Mark paid' })).toBeEnabled();
  await expect(editor.locator('.loan-payment-breakdown dt')).toHaveText([
    'Payment', 'Principal', 'Interest', 'Balance after payment'
  ]);
  await expect(editor.locator('.loan-payment-total strong')).toHaveText('€100.00');
  expect(Number(await editor.locator('.loan-payment-total strong').evaluate((element) =>
    getComputedStyle(element).fontWeight
  ))).toBeGreaterThanOrEqual(700);
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [theme, green] of [['light', 'rgb(37, 134, 111)'], ['dark', 'rgb(114, 196, 164)']]) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const mark = editor.getByRole('button', { name: 'Mark paid' });
      await expect(mark).toHaveCSS('border-top-color', green);
      const box = (await editor.boundingBox())!;
      const markBox = (await mark.boundingBox())!;
      const editBox = (await editor.getByRole('button', { name: 'Edit loan' }).boundingBox())!;
      const closeBox = (await editor.getByRole('button', { name: 'Close', exact: true }).boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(460);
      expect(markBox.x).toBeLessThan(editBox.x);
      if (width >= 375) {
        expect(Math.abs(markBox.y - editBox.y)).toBeLessThan(1);
        expect(Math.abs(editBox.y - closeBox.y)).toBeLessThan(1);
        expect(closeBox.x).toBeGreaterThan(editBox.x + editBox.width);
      }
      for (const action of [markBox, editBox, closeBox]) {
        expect(action.x).toBeGreaterThanOrEqual(box.x);
        expect(action.x + action.width).toBeLessThanOrEqual(box.x + box.width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 1280, height: 812 });
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await button('Overview').click();
  await page.locator('.calendar-day.selected .calendar-entry.loan').filter({ hasText: id }).click();
  await page.locator('.loan-payment-dialog').getByRole('button', { name: 'Edit loan' }).click();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Loans & mortgage' })).toHaveAttribute('aria-current', 'page');
  let loanEditor = page.locator('.loan-dialog.has-showcase');
  await expect(loanEditor.getByLabel('Property or loan name')).toHaveValue(id);
  await expect(loanEditor.getByRole('button', { name: 'Save analysis' })).toBeVisible();
  await loanEditor.getByRole('button', { name: 'Save analysis' }).click();
  await expect(loanEditor).toHaveCount(0);
  await button('Overview').click();
  await page.locator('.calendar-day.selected .date-number').click();
  await page.getByRole('dialog', { name: 'Day details' }).getByText(id + ' · installment 1').click();
  await page.locator('.loan-payment-dialog').getByRole('button', { name: 'Edit loan' }).click();
  await expect(page.getByRole('dialog', { name: 'Day details' })).toHaveCount(0);
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Loans & mortgage' })).toHaveAttribute('aria-current', 'page');
  loanEditor = page.locator('.loan-dialog.has-showcase');
  await expect(loanEditor.getByLabel('Property or loan name')).toHaveValue(id);
  await loanEditor.getByRole('button', { name: 'Cancel' }).click();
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
  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('daymark-preview-loans');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const transactions = await new Promise<any[]>((resolve, reject) => {
      const request = db.transaction('transactions').objectStore('transactions').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return transactions;
  });
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({
    title: id + ' · installment 1', date: today,
    details: { budget_type: 'transaction', amount: '100.00', direction: 'expense', category: 'custom:Loans' }
  });

  const correctToZero = async () => {
    await loan.getByRole('button', { name: 'Edit' }).click();
    const form = page.locator('.loan-dialog.has-showcase');
    await form.getByRole('button', { name: 'Edit', exact: true }).click();
    await form.getByLabel('Payments already made').fill('0');
    await form.getByRole('button', { name: 'Save analysis' }).click();
    await expect(form).toHaveCount(0);
    await expect(loan.getByText('0 of 12 paid')).toBeVisible();
  };
  const payAgain = async () => {
    await due.click();
    await page.locator('.loan-payment-dialog').getByRole('button', { name: 'Mark paid' }).click();
    await expect(loan.getByText('1 of 12 paid')).toBeVisible();
  };
  const recent = page.locator('.budget-recent-panel');
  const expense = recent.locator('.budget-transaction').filter({ hasText: id + ' · installment 1' });
  await correctToZero();
  await button('Budget').click();
  await expect(expense).toHaveCount(1);
  await button('Loans & mortgage').click();
  await payAgain();
  await button('Budget').click();
  await expect(expense).toHaveCount(1);
  await expense.getByRole('button', { name: 'Edit' }).click();
  page.once('dialog', (confirmation) => confirmation.accept());
  await page.getByRole('dialog').locator('.showcase-delete').dispatchEvent('click');
  await expect(expense).toHaveCount(0);
  await button('Loans & mortgage').click();
  await correctToZero();
  await payAgain();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Budget').click();
  await expect(expense).toHaveCount(0);
});

test('preview payment ledger is atomic across tabs and survives corrections and deletion', async ({ page }) => {
  await page.goto('/?preview=1');
  const result = await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)') as (path: string) => Promise<any>;
    const api = await load('/src/lib/loans-preview.ts');
    const loan = {
      id: crypto.randomUUID(), kind: 'loan', title: 'Preview atomic', date: null, priority: 'medium',
      completed: false, notes: '', files: [], created_at: 'created', updated_at: 'v1',
      details: { principal: '1200', interest: '0', years: '1', first_payment_date: '2027-01-15',
        payment_day: '15', payments_made: '0' }
    };
    await api.savePreviewLoan(loan);
    const paid = { ...loan, updated_at: 'v2', details: { ...loan.details, payments_made: '1' } };
    const attempts = await Promise.allSettled([
      api.savePreviewLoan(paid, 'v1', 1, '2026-12-24'),
      api.savePreviewLoan({ ...paid, updated_at: 'v3' }, 'v1', 1, '2026-12-24')
    ]);
    let rows = await api.previewLoans();
    const current = rows.find((item: any) => item.id === loan.id);
    const entry = rows.find((item: any) => item.kind === 'budget');
    const corrected = { ...current, updated_at: 'v4', details: { ...current.details, payments_made: '0' } };
    await api.savePreviewLoan(corrected, current.updated_at);
    const edited = { ...entry, title: 'Edited payment', updated_at: 'edited' };
    await api.updatePreviewTransaction(entry.id, entry.updated_at, edited);
    await api.savePreviewLoan({ ...paid, updated_at: 'v5' }, 'v4', 1, '2026-12-25');
    rows = await api.previewLoans();
    const afterEdit = rows.filter((item: any) => item.kind === 'budget');
    await api.savePreviewLoan({ ...corrected, updated_at: 'v6' }, 'v5');
    await api.updatePreviewTransaction(entry.id, 'edited');
    await api.savePreviewLoan({ ...paid, updated_at: 'v7' }, 'v6', 1, '2026-12-26');
    const afterDelete = await api.previewLoans();
    const invalid = await Promise.allSettled([
      api.savePreviewLoan({ ...paid, updated_at: 'v8', details: { ...paid.details, payments_made: '3' } }, 'v7', 3, '2026-12-27')
    ]);
    const large = { ...loan, id: crypto.randomUUID(), details: {
      ...loan.details, principal: '1000000000.01', years: '0.083333333333'
    }};
    await api.savePreviewLoan(large);
    const tooLarge = await Promise.allSettled([api.savePreviewLoan({
      ...large, updated_at: 'large-paid', details: { ...large.details, payments_made: '1' }
    }, 'v1', 1, '2026-12-24')]);
    const finalRows = await api.previewLoans();
    return { successes: attempts.filter((r) => r.status === 'fulfilled').length, entry, afterEdit,
      budgetsAfterDelete: afterDelete.filter((item: any) => item.kind === 'budget').length,
      loanAfterInvalid: finalRows.find((item: any) => item.id === loan.id),
      invalid: invalid[0].status, tooLarge: tooLarge[0].status,
      largeError: tooLarge[0].status === 'rejected' ? tooLarge[0].reason.message : '',
      largeAfter: finalRows.find((item: any) => item.id === large.id),
      finalBudgets: finalRows.filter((item: any) => item.kind === 'budget').length };
  });
  expect(result.successes).toBe(1);
  expect(result.entry).toMatchObject({ date: '2026-12-24', details: { amount: '100.00', category: 'housing' } });
  expect(result.afterEdit).toHaveLength(1);
  expect(result.afterEdit[0].title).toBe('Edited payment');
  expect(result.budgetsAfterDelete).toBe(0);
  expect(result.invalid).toBe('rejected');
  expect(result.loanAfterInvalid.details.payments_made).toBe('1');
  expect(result.tooLarge).toBe('rejected');
  expect(result.largeError).toContain('exceeds the supported budget transaction amount');
  expect(result.largeAfter.updated_at).toBe('v1');
  expect(result.largeAfter.details.payments_made).toBe('0');
  expect(result.finalBudgets).toBe(0);
});

test('navigation waits for hydration before accepting interaction', async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (request.resourceType() === 'script' && !request.url().includes('appearance.js')) await gate;
    await route.continue();
  });
  try {
    await page.goto('/?preview=1', { waitUntil: 'commit' });
    const app = page.locator('#app');
    await expect(app).toHaveAttribute('inert', '');
    const budget = page.locator('button[data-view="budget"]');
    const box = await budget.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(page.locator('#heading-title')).toHaveText('Overview');
  } finally {
    release();
  }
  await page.getByRole('button', { name: 'Budget', exact: true }).click();
  await expect(page.locator('#heading-title')).toHaveText('Budget');
  await expect(page.locator('#preview-ticker')).toContainText(
    'loans and their payment transactions are saved on this device'
  );
});

test('preview reports stale payment edits and deletes while ordinary transactions remain editable', async ({ page, context }) => {
  await page.goto('/?preview=1');
  await page.evaluate(async () => {
    const load = new Function('path', 'return import(path)') as (path: string) => Promise<any>;
    const api = await load('/src/lib/loans-preview.ts');
    const date = new Date();
    const today = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
    const loan = {
      id: crypto.randomUUID(), kind: 'loan', title: 'Stale preview payment', date: null,
      priority: 'medium', completed: false, notes: '', files: [], created_at: 'created', updated_at: 'v1',
      details: { principal: '1200', interest: '0', years: '1', first_payment_date: today,
        payment_day: String(date.getDate()), payments_made: '0' }
    };
    await api.savePreviewLoan(loan);
    await api.savePreviewLoan({ ...loan, updated_at: 'v2',
      details: { ...loan.details, payments_made: '1' } }, 'v1', 1, today);
  });
  await page.reload();
  const second = await context.newPage();
  await second.goto('/?preview=1');
  const name = 'Stale preview payment · installment 1';
  const recent = (p: typeof page) => p.locator('.budget-recent-panel');
  const transaction = (p: typeof page) => recent(p).locator('.budget-transaction').filter({ hasText: name });
  for (const p of [page, second]) {
    await p.getByRole('button', { name: 'Budget', exact: true }).click();
    await expect(p.getByRole('button', { name: 'Budget', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(transaction(p)).toHaveCount(1);
  }
  await transaction(page).getByRole('button', { name: 'Edit' }).click();
  await transaction(second).getByRole('button', { name: 'Edit' }).click();
  second.once('dialog', (confirmation) => confirmation.accept());
  await second.getByRole('dialog').locator('.showcase-delete').dispatchEvent('click');
  await expect(transaction(second)).toHaveCount(0);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog.getByLabel('Transaction name').fill('Stale edit');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('changed elsewhere');
  await dialog.getByRole('button', { name: 'Back to details' }).click();
  page.once('dialog', (confirmation) => confirmation.accept());
  await dialog.locator('.showcase-delete').dispatchEvent('click');
  await expect(dialog.getByRole('alert')).toContainText('changed elsewhere');
  await second.getByRole('button', { name: 'Add transaction', exact: true }).click();
  const ordinary = second.getByRole('dialog');
  await ordinary.getByLabel('Transaction name').fill('Ordinary preview');
  await ordinary.getByLabel('Amount').fill('3');
  await ordinary.getByRole('button', { name: 'Save', exact: true }).click();
  const row = recent(second).locator('.budget-transaction').filter({ hasText: 'Ordinary preview' });
  await row.getByRole('button', { name: 'Edit' }).click();
  await ordinary.getByRole('button', { name: 'Edit', exact: true }).click();
  await ordinary.getByLabel('Transaction name').fill('Ordinary edited');
  await ordinary.getByRole('button', { name: 'Save', exact: true }).click();
  const edited = recent(second).locator('.budget-transaction').filter({ hasText: 'Ordinary edited' });
  await expect(edited).toHaveCount(1);
  await edited.getByRole('button', { name: 'Edit' }).click();
  second.once('dialog', (confirmation) => confirmation.accept());
  await ordinary.locator('.showcase-delete').dispatchEvent('click');
  await expect(edited).toHaveCount(0);
  await second.close();
});

for (const mode of ['preview', 'database'] as const) {
test(`a mortgage due today can be paid in ${mode} mode`, async ({
  page
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto(mode === 'preview' ? '/?preview=1' : '/');
  await page.waitForLoadState('networkidle');
  const today = await page.evaluate(() =>
    new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  );
  const title = `Due mortgage ${Date.now()}`;
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await button('Menu').click();
  await button('Loans & mortgage').click();
  await button('Add property or loan').click();
  await dialog.getByRole('radio', { name: /Mortgage/ }).click();
  await dialog.getByLabel('Loan name').fill(title);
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
  await expect(page.locator('.sync-status')).toHaveCount(0);
  const loan = page.getByRole('article', { name: title });
  const due = loan.getByRole('button', { name: `Review payment due today: ${title}` });
  await expect(due).toBeVisible();
  await expect(due).toHaveCSS('animation-name', 'none');
  expect(await due.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe(
    'none'
  );
  if (mode === 'preview')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await due.click();
  await dialog.getByRole('button', { name: 'Mark paid' }).click();
  await expect(dialog).toBeHidden();
  await expect(due).toHaveCount(0);
  await expect(loan.getByText('1 of 360 paid')).toBeVisible();
  await button('Menu').click();
  await button('Overview').click();
  await expect(page.locator('.day-entry').filter({ hasText: title })).toContainText('Paid');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('Menu').click();
  await button('Budget').click();
  const showAll = page.getByRole('button', { name: 'Show all recent transactions' });
  if (await showAll.isVisible()) await showAll.click();
  const expense = page.locator('.budget-recent-panel .budget-transaction')
    .filter({ hasText: `${title} · installment 1` });
  await expect(expense).toHaveCount(1);
  await expect(expense).toContainText('Housing');
  await expect(expense).toContainText(today);
});
}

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
