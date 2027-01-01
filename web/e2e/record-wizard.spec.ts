import { expect, test, type Locator, type Page } from '@playwright/test';
import { next, petWizard, skip } from './record-wizard';

const fields = [
  'Vehicle name', 'Brand', 'Model', 'Plate number', 'Year', 'Mileage (km)',
  'Pet name', 'Breed', 'Color', 'Birthday', 'Neutered', 'Chipped',
  'Document name', 'Document type', 'Reference', 'Issue date', 'Expiry date',
  'Reminder days before expiry (0 = none)', 'Expiry priority'
];

async function onlyField(dialog: Locator, ...labels: string[]) {
  for (const field of fields) {
    const locator = dialog.getByLabel(field, { exact: true });
    if (labels.includes(field)) await expect(locator).toBeVisible();
    else await expect(locator).toBeHidden();
  }
}

async function mobileLayout(page: Page, dialog: Locator, width: number, label?: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  if (label) {
    const field = dialog.getByLabel(label, { exact: true });
    const type = await field.getAttribute('type');
    if (type !== 'checkbox' && type !== 'radio') {
      expect(await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    }
  }
}

test('pet wizard validates names and retains values when moving back and skipping', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pets', exact: true }).click();
  await page.getByRole('button', { name: 'Add pet' }).click();
  const dialog = page.getByRole('dialog');
  await onlyField(dialog, 'Pet name');
  await dialog.getByLabel('Pet name').fill('   ');
  await next(dialog);
  await expect(dialog.getByRole('alert')).toContainText('name');
  await dialog.getByLabel('Pet name').fill('Wizard pet');
  await next(dialog);
  await onlyField(dialog, 'Breed');
  await skip(dialog);
  await onlyField(dialog, 'Color');
  await dialog.getByLabel('Color').fill('Black');
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dialog.getByLabel('Breed')).toHaveValue('');
  await dialog.getByLabel('Breed').fill('Tabby');
  await next(dialog);
  await expect(dialog.getByLabel('Color')).toHaveValue('Black');
  await next(dialog);
  await onlyField(dialog, 'Birthday');
  await dialog.getByLabel('Birthday').fill('2020-05-04');
  await next(dialog);
  await onlyField(dialog, 'Neutered', 'Chipped');
  await expect(dialog.getByRole('group', { name: 'Pet status' })).toBeVisible();
  await expect(dialog.getByText('Step 5 of 5', { exact: false })).toBeVisible();
  await dialog.getByLabel('Neutered').check();
  await dialog.getByLabel('Chipped').check();
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dialog.getByLabel('Birthday')).toHaveValue('2020-05-04');
  await next(dialog);
  await expect(dialog.getByLabel('Neutered')).toBeChecked();
  await expect(dialog.getByLabel('Chipped')).toBeChecked();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const card = page.locator('.records-card').filter({ hasText: 'Wizard pet' });
  await card.getByRole('button', { name: 'View pet info' }).click();
  await expect(dialog.locator('.showcase-fact').locator('dd')).toHaveText([
    'Tabby', 'Black', '4 May 2020', 'Yes', 'Yes'
  ]);
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Neutered')).toBeChecked();
  await expect(dialog.getByLabel('Chipped')).toBeChecked();
});

test('skipping the combined pet status clears both choices', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pets', exact: true }).click();
  await page.getByRole('button', { name: 'Add pet' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Pet name').fill('Skipped status pet');
  await next(dialog);
  await skip(dialog);
  await skip(dialog);
  await skip(dialog);
  await onlyField(dialog, 'Neutered', 'Chipped');
  await dialog.getByLabel('Neutered').check();
  await dialog.getByLabel('Chipped').check();
  await skip(dialog);
  const card = page.locator('.records-card').filter({ hasText: 'Skipped status pet' });
  await card.getByRole('button', { name: 'View pet info' }).click();
  await expect(dialog.locator('.showcase-fact').filter({ hasText: 'Neutered' })).toContainText('No');
  await expect(dialog.locator('.showcase-fact').filter({ hasText: 'Chipped' })).toContainText('No');
});

test('retrying a pet creation keeps the combined status and photo step', async ({ page }) => {
  const name = `Retry status pet ${Date.now()}`;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pets', exact: true }).click();
  await page.getByRole('button', { name: 'Add pet' }).click();
  const dialog = page.getByRole('dialog');
  await page.route('**/action', (route) =>
    route.fulfill({ status: 400, json: { message: 'Please review this pet.' } }), { times: 1 });
  await petWizard(dialog, { name, neutered: true, chipped: true });
  await page.getByRole('button', { name: 'Review edit' }).click();
  await expect(dialog.getByLabel('Pet name')).toHaveValue(name);
  await next(dialog);
  await skip(dialog);
  await skip(dialog);
  await skip(dialog);
  await onlyField(dialog, 'Neutered', 'Chipped');
  await expect(dialog.getByText('Step 5 of 6', { exact: false })).toBeVisible();
  await expect(dialog.getByLabel('Neutered')).toBeChecked();
  await expect(dialog.getByLabel('Chipped')).toBeChecked();
  await next(dialog);
  await expect(dialog.getByRole('heading', { name: 'Profile photo' })).toBeVisible();
  const image = await page.screenshot();
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'pet.png', mimeType: 'image/png', buffer: image
  });
  await expect(dialog.getByAltText('Preview attachment')).toBeVisible();
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dialog.getByLabel('Neutered')).toBeChecked();
  await expect(dialog.getByLabel('Chipped')).toBeChecked();
  await next(dialog);
  await expect(dialog.getByAltText('Preview attachment')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  const card = page.locator('.records-card').filter({ hasText: name });
  await card.getByRole('button', { name: 'View pet info' }).click();
  await expect(dialog.locator('.showcase-fact').filter({ hasText: 'Neutered' })).toContainText('Yes');
  await expect(dialog.locator('.showcase-fact').filter({ hasText: 'Chipped' })).toContainText('Yes');
  await expect(dialog.getByAltText('Photo of ' + name)).toBeVisible();
});

test('document wizard adds priority only for an expiry and retains values across back', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Documents', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add document' }).click();
  await onlyField(dialog, 'Document name');
  await dialog.getByLabel('Document name').fill('No expiry');
  await next(dialog);
  for (const label of ['Document type', 'Reference', 'Issue date', 'Expiry date',
    'Reminder days before expiry (0 = none)']) {
    await onlyField(dialog, label);
    await skip(dialog);
  }
  await expect(dialog.getByLabel('Expiry priority', { exact: true })).toBeHidden();
  await expect(dialog.locator('input[type=file]')).toBeAttached();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.records-card').filter({ hasText: 'No expiry' })).toBeVisible();

  await page.getByRole('button', { name: 'Add document' }).click();
  await dialog.getByLabel('Document name').fill('Expiring document');
  await next(dialog);
  await dialog.getByLabel('Document type').fill('Passport');
  await next(dialog);
  await dialog.getByLabel('Reference').fill('REF-123');
  await next(dialog);
  await skip(dialog);
  await dialog.getByLabel('Expiry date').fill('2030-07-01');
  await next(dialog);
  await onlyField(dialog, 'Reminder days before expiry (0 = none)');
  await dialog.getByLabel('Reminder days before expiry (0 = none)').fill('14');
  await next(dialog);
  await onlyField(dialog, 'Expiry priority');
  await dialog.getByLabel('Expiry priority').selectOption('high');
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dialog.getByLabel('Reminder days before expiry (0 = none)')).toHaveValue('14');
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await dialog.getByLabel('Expiry date').clear();
  await next(dialog);
  await next(dialog);
  await expect(dialog.getByLabel('Expiry priority', { exact: true })).toBeHidden();
  await expect(dialog.locator('input[type=file]')).toBeAttached();
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await dialog.getByLabel('Expiry date').fill('2030-07-01');
  await next(dialog);
  await next(dialog);
  await expect(dialog.getByLabel('Expiry priority')).toHaveValue('high');
  await next(dialog);
  await expect(dialog.locator('input[type=file]')).toBeAttached();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const card = page.locator('.records-card').filter({ hasText: 'Expiring document' });
  await card.getByRole('button', { name: 'View document info' }).click();
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dialog.getByLabel('Reference')).toHaveValue('REF-123');
  await expect(dialog.getByLabel('Expiry date')).toHaveValue('2030-07-01');
  await expect(dialog.getByLabel('Reminder days before expiry (0 = none)')).toHaveValue('14');
  await expect(dialog.getByLabel('Expiry priority')).toHaveValue('high');
});

for (const width of [320, 375]) {
  test(`all record wizard steps fit and retain readable controls at ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    const dialog = page.getByRole('dialog');
    for (const [view, add, labels] of [
      ['Vehicles', 'Add vehicle', ['Vehicle name', 'Brand', 'Model', 'Plate number', 'Year', 'Mileage (km)']],
      ['Pets', 'Add pet', ['Pet name', 'Breed', 'Color', 'Birthday', 'Neutered']],
      ['Documents', 'Add document', ['Document name', 'Document type', 'Reference', 'Issue date',
        'Expiry date', 'Reminder days before expiry (0 = none)', 'Expiry priority']]
    ] as const) {
      await page.getByRole('button', { name: 'Menu' }).click();
      await page.getByRole('button', { name: view, exact: true }).click();
      await page.getByRole('button', { name: add, exact: true }).click();
      await mobileLayout(page, dialog, width);
      if (view === 'Vehicles') await dialog.getByRole('radio', { name: 'Car', exact: true }).click();
      for (const [index, label] of labels.entries()) {
        await onlyField(dialog, ...(label === 'Neutered' ? ['Neutered', 'Chipped'] : [label]));
        await mobileLayout(page, dialog, width, label);
        if (label === 'Neutered') {
          await mobileLayout(page, dialog, width, 'Chipped');
          await dialog.getByLabel('Chipped').focus();
          await page.keyboard.press('Space');
          await expect(dialog.getByLabel('Chipped')).toBeChecked();
        }
        if (index === 0) {
          await dialog.getByLabel(label, { exact: true }).fill(`Mobile ${view}`);
          await next(dialog);
        } else if (label === 'Expiry date') {
          await dialog.getByLabel(label, { exact: true }).fill('2030-07-01');
          await next(dialog);
        } else if (label === 'Expiry priority') {
          await next(dialog);
        } else if (index === labels.length - 1) {
          await dialog.getByRole('button', { name: 'Save', exact: true }).click();
        } else await skip(dialog);
      }
      if (view === 'Documents') {
        await mobileLayout(page, dialog, width);
        await expect(dialog.locator('input[type=file]')).toBeAttached();
        await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      }
      await expect(dialog).toBeHidden();
    }
  });
}
