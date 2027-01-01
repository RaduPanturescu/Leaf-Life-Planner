import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { documentWizard } from './record-wizard';
test('account, calendar, task, files and admin work with local bindings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => console.error(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    if (
      !req.url().startsWith('http://127.0.0.1:5196') &&
      !req.url().startsWith('blob:') &&
      !req.url().startsWith('data:')
    )
      errors.push('Unexpected request outside Leaf');
  });
  const t = 'Read ' + Date.now();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const edit = page.getByRole('dialog');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.screenshot({ path: '.wrangler/desktop.png' });
  const today = await page.locator('.calendar-day.selected').getAttribute('data-day');
  await button('To-do lists').click();
  await button('Add to-do').click();
  await edit.getByLabel('Task name').fill(t);
  await edit.getByLabel('Due date').fill(today!);
  await button('Save Item').click();
  await button('Mark complete ' + t).click();
  await expect(page.locator('.todo-completed')).not.toHaveAttribute('open');
  await expect(button('Mark incomplete ' + t)).toBeHidden();
  await page.locator('.todo-completed summary').click();
  await expect(button('Mark incomplete ' + t)).toBeVisible();
  await button('Overview').click();
  await button('To-do lists').click();
  await expect(page.locator('.todo-completed')).not.toHaveAttribute('open');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await button('To-do lists').click();
  await expect(page.locator('.todo-completed')).not.toHaveAttribute('open');
  await page.locator('.todo-completed summary').click();
  await expect(button('Mark incomplete ' + t)).toBeVisible();
  await button('Documents').click();
  await button('Add document').click();
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const buffer = Buffer.from(await pdf.save({ useObjectStreams: false }));
  await documentWizard(edit, {
    name: t + ' document',
    expiry: '2028-03-01',
    attach: async () => {
      await edit.locator('input[type=file]').setInputFiles({
        name: 'file.pdf', mimeType: 'application/pdf', buffer
      });
      await expect(edit.getByText('Preview PDF')).toBeVisible({ timeout: 15000 });
      await edit.getByRole('button', { name: 'Back', exact: true }).click();
      await edit.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(edit.getByText('Preview PDF')).toBeVisible();
    }
  });
  await expect(edit).not.toBeVisible();
  const doc = page.locator('details.records-card').filter({ hasText: t + ' document' });
  await expect(doc.locator('a')).toBeVisible();
  await expect(doc.locator('a')).toHaveAttribute('href', /^\/file\//);
  const fileUrl = await doc.locator('a').getAttribute('href');
  const download = await page.request.get(fileUrl!);
  expect(download.status()).toBe(200);
  expect(download.headers()['content-disposition']).toContain('attachment');
  await button('Administration').click();
  await expect(page.getByText('Storage and costs')).toBeVisible();
  await expect(page.getByLabel('New maximum')).toHaveAttribute('inputmode', 'numeric');
  await page.getByLabel('New maximum').fill('25');
  await expect(button('Save limit')).toBeDisabled();
  await expect(
    page.getByText('$0.28', { exact: true }).or(page.getByText('$0.23', { exact: true }))
  ).toBeVisible();
  const email = 'guest' + Date.now() + '@example.com';
  await page.getByLabel('Allowed email', { exact: true }).fill(email);
  await button('Allow email').click();
  await expect(page.getByText(email)).toBeVisible();
  expect(errors).toEqual([]);
});
test('mobile demo navigates each planner view without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  page.on('pageerror', (e) => console.error(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: '.wrangler/phone.png', fullPage: true });
  for (const name of [
    'To-do lists',
    'Shopping',
    'Anniversaries',
    'Documents',
    'Vehicles',
    'Pets',
    'Medication',
    'Budget',
    'Loans & mortgage',
    'Investments',
    'Administration',
    'Overview'
  ]) {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      name === 'Administration' ? 'Admin' : name
    );
    if (name === 'Documents' || name === 'Pets')
      await expect(page.locator('#list-count')).toHaveText('0 records');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  }
  expect(errors).toEqual([]);
});
