import { expect, test } from '@playwright/test';

test('pet portrait uploads, replaces and survives edits and reload', async ({ page }) => {
  const name = 'Pet ' + Date.now();
  const dialog = page.getByRole('dialog');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pets', exact: true }).click();
  await page.getByRole('button', { name: 'Add pet' }).click();
  await dialog.getByLabel('Pet name').fill(name);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const card = page.locator('.records-card').filter({ hasText: name });
  const portrait = card.locator('summary .records-pet-avatar');
  await expect(portrait).toHaveCount(0);
  await card.getByRole('button', { name: 'View pet info' }).click();
  const upload = dialog.getByLabel('Upload picture of ' + name);
  await expect(upload).toBeVisible();
  await upload.setInputFiles({ name: 'wrong.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') });
  await expect(dialog.getByRole('alert')).toContainText('Unsupported file type');
  await expect(upload).toBeVisible();
  const image = await page.screenshot();
  await upload.setInputFiles({ name: 'pet.png', mimeType: 'image/png', buffer: image });
  const change = dialog.getByLabel('Change photo of ' + name);
  await expect(change).toBeAttached();
  await expect(dialog.getByAltText('Photo of ' + name)).toBeVisible();
  const titleBox = (await dialog.locator('.showcase-title').boundingBox())!;
  const photoBox = (await dialog.locator('.pet-photo-control').boundingBox())!;
  expect(Math.abs(titleBox.y + titleBox.height / 2 - photoBox.y - photoBox.height / 2)).toBeLessThan(1);
  await expect(dialog.getByAltText('Photo of ' + name)).toHaveAttribute('src', /^\/file\//);
  await expect(upload).toHaveCount(0);
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const first = await dialog.getByAltText('Photo of ' + name).getAttribute('src');
  await expect(portrait).toHaveAttribute('src', first!);
  await change.setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: image });
  await expect.poll(async () => {
    const src = await dialog.getByAltText('Photo of ' + name).getAttribute('src');
    return !!src && src.startsWith('/file/') && src !== first;
  }).toBe(true);
  await expect(page.locator('.sync-status')).toHaveCount(0);
  const replacement = await dialog.getByAltText('Photo of ' + name).getAttribute('src');
  await expect(portrait).toHaveAttribute('src', replacement!);
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog.getByLabel('Color').fill('Black');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pets', exact: true }).click();
  await expect(card).not.toHaveAttribute('open', '');
  await expect(portrait).toBeVisible();
  await expect(portrait).toHaveAttribute('src', replacement!);
  await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await card.locator('summary').first().click();
  await card.getByRole('button', { name: 'View pet info' }).click();
  await expect(dialog.getByAltText('Photo of ' + name)).toBeVisible();
  await expect(dialog.getByLabel('Change photo of ' + name)).toBeAttached();
  await expect(dialog).toContainText('Black');
});

test('a failed pet photo save preserves the old photo and can be reviewed', async ({ page }) => {
  const name = 'Retry pet ' + Date.now();
  const dialog = page.getByRole('dialog');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Pets', exact: true }).click();
  await page.getByRole('button', { name: 'Add pet' }).click();
  await dialog.getByLabel('Pet name').fill(name);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  const card = page.locator('.records-card').filter({ hasText: name });
  await card.getByRole('button', { name: 'View pet info' }).click();
  const image = await page.screenshot();
  await dialog.getByLabel('Upload picture of ' + name).setInputFiles({
    name: 'pet.png', mimeType: 'image/png', buffer: image
  });
  await expect(dialog.getByAltText('Photo of ' + name)).toHaveAttribute('src', /^\/file\//);
  await expect(page.locator('.sync-status')).toHaveCount(0);
  const old = await dialog.getByAltText('Photo of ' + name).getAttribute('src');
  await page.route('**/action', (route) =>
    route.fulfill({ status: 400, json: { message: 'No space for this image.' } }), { times: 1 });
  await dialog.getByLabel('Change photo of ' + name).setInputFiles({
    name: 'new.png', mimeType: 'image/png', buffer: image
  });
  await expect(page.getByRole('alert')).toContainText('No space');
  await expect(dialog.getByAltText('Photo of ' + name)).toHaveAttribute('src', old!);
  await expect(card.locator('summary .records-pet-avatar')).toHaveAttribute('src', old!);
  await dialog.getByRole('button', { name: 'Close details' }).click();
  await page.getByRole('button', { name: 'Review edit' }).click();
  await expect(dialog.getByAltText('Preview attachment')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await card.getByRole('button', { name: 'View pet info' }).click();
  await expect.poll(async () => {
    const src = await dialog.getByAltText('Photo of ' + name).getAttribute('src');
    return !!src && src.startsWith('/file/') && src !== old;
  }).toBe(true);
});
