import { test, expect } from '@playwright/test';

test('calendar filters keep day details and clearing completes the selected date', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const grid = page.locator('#calendar-grid');
  const day = page.locator('.day-card');
  const tasks = page.locator('[data-calendar-filter="todo"]');
  await expect(grid.getByText('Plan the week')).toBeVisible();
  await tasks.click();
  await expect(grid.getByText('Plan the week')).toHaveCount(0);
  await expect(day.getByText('Plan the week')).toBeVisible();
  await tasks.click();
  await day.getByText('Plan the week').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('#clear-day').focus();
  await expect(page.locator('#clear-month')).not.toHaveAttribute('inert', '');
  await page.keyboard.press('Escape');
  await expect(page.locator('#clear-day')).toHaveAttribute('aria-expanded', 'false');
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#clear-day').dispatchEvent('click', { detail: 0 });
  await expect(day.getByRole('button', { name: /Mark incomplete/ })).toHaveCount(2);
  await expect(grid.locator('.done')).toHaveCount(2);
});

test('preview profile and admin controls work independently of hosted credentials', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Open account profile' }).click();
  await page.getByLabel('Display name', { exact: true }).fill('Fern');
  await page.getByRole('button', { name: 'Save display name' }).click();
  await expect(page.locator('#account-name')).toHaveText('Fern');
  await page.getByRole('button', { name: 'Administration' }).click();
  await expect(page.getByRole('button', { name: 'Disable', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Pause registration' }).click();
  await expect(page.getByText('Registration is paused')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Storage and costs' })).toBeVisible();
});

test('install icons are full-size Leaf renders on desktop and mobile', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const icons = await page.evaluate(async () => {
    const link = (rel: string) => document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)!.href;
    const manifest = (await (await fetch(link('manifest'))).json()) as {
      icons: { src: string; sizes: string; type: string }[];
    };
    const images = [
      ...manifest.icons.filter((i) => i.type === 'image/png'),
      { src: link('apple-touch-icon'), sizes: '180x180' }
    ];
    return Promise.all(
      images.map(async ({ src, sizes }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, img.width, img.height).data;
        const colors = new Set<number>();
        for (let i = 0; i < data.length; i += 4)
          colors.add((data[i] << 16) + (data[i + 1] << 8) + data[i + 2]);
        return [sizes === img.width + 'x' + img.height, colors.has(0xa0ebd5), colors.has(0x70e1bf)];
      })
    );
  });
  expect(icons).toEqual(Array(4).fill([true, true, true]));
});
