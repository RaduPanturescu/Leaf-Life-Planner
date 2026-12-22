import { expect, test } from '@playwright/test';

test('profile picture uploads, replaces, persists and can be removed', async ({ page }) => {
  page.on('pageerror', (error) => console.error(error));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Open profile', exact: true }).click();
  const remove = page.getByRole('button', { name: 'Remove picture' });
  if (await remove.isVisible()) await remove.click();
  const upload = page.getByLabel('Upload picture of your profile');
  await upload.setInputFiles({ name: 'invalid.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') });
  await expect(page.getByRole('alert')).toContainText('Unsupported file type');
  const image = await page.screenshot();
  await upload.setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: image });
  const picture = page.getByAltText('Photo of your profile');
  await expect(picture).toHaveAttribute('src', /^\/file\//);
  const first = await picture.getAttribute('src');
  await expect(page.locator('#top-avatar img')).toHaveAttribute('src', first!);
  await expect(page.locator('#avatar img')).toHaveAttribute('src', first!);
  await page.route('**/action', (route) =>
    route.fulfill({ status: 400, json: { message: 'No space for this image.' } }), { times: 1 });
  await page.getByLabel('Change photo of your profile').setInputFiles({
    name: 'rejected.png', mimeType: 'image/png', buffer: image
  });
  await expect(page.getByRole('alert')).toContainText('No space for this image.');
  await expect(picture).toHaveAttribute('src', first!);
  await expect(page.locator('#top-avatar img')).toHaveAttribute('src', first!);
  await page.getByLabel('Change photo of your profile').setInputFiles({
    name: 'replacement.png', mimeType: 'image/png', buffer: image
  });
  await expect.poll(async () => (await picture.getAttribute('src')) !== first).toBe(true);
  const replacement = await picture.getAttribute('src');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#top-avatar img')).toHaveAttribute('src', replacement!);
  await page.getByRole('button', { name: 'Open profile', exact: true }).click();
  await expect(picture).toHaveAttribute('src', replacement!);
  await remove.click();
  await expect(page.getByLabel('Upload picture of your profile')).toBeAttached();
  await expect(page.locator('#top-avatar img')).toHaveCount(0);
  await expect(page.locator('#avatar img')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#top-avatar img')).toHaveCount(0);
});

test('preview profile picture stays local and can be removed', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Open profile', exact: true }).click();
  const image = await page.screenshot();
  await page.getByLabel('Upload picture of your profile').setInputFiles({
    name: 'preview.png', mimeType: 'image/png', buffer: image
  });
  await expect(page.locator('#top-avatar img')).toHaveAttribute('src', /^blob:/);
  await page.getByRole('button', { name: 'Remove picture' }).click();
  await expect(page.locator('#top-avatar img')).toHaveCount(0);
});
