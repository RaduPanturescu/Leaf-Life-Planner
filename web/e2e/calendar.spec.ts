import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test('birthday calendar entries show a cake on the right, even for long names', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  });
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await page.getByRole('button', { name: 'Add birthday' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel("Person's name").fill('A birthday name long enough to overflow the calendar');
  await editor.getByLabel('Birthday', { exact: true }).fill(today);
  await editor.getByRole('button', { name: 'Save birthday' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  const birthday = page.locator(`[data-day="${today}"] .calendar-entry.anniversary`);
  const cake = birthday.locator('.birthday-cake');
  await expect(cake).toHaveText('🎂');
  await expect(page.locator('.calendar-entry:not(.anniversary) .birthday-cake')).toHaveCount(0);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 850 });
    const box = (await birthday.boundingBox())!;
    const icon = (await cake.boundingBox())!;
    expect(icon.x).toBeGreaterThan(box.x);
    expect(icon.x + icon.width).toBeLessThanOrEqual(box.x + box.width);
  }
});

test('overview Add new defaults to today or the selected calendar date', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const dialog = page.getByRole('dialog');
  const date = dialog.getByLabel('Date', { exact: true });
  const add = page.getByRole('button', { name: 'Add new', exact: true });
  const today = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  });
  await add.click();
  await expect(date).toHaveValue(today);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  const target = page.locator('.calendar-day:not(.outside):not(.selected)').first();
  const selected = (await target.getAttribute('data-day'))!;
  await target.locator('.date-number').click();
  await add.click();
  await expect(date).toHaveValue(selected);
  await dialog.getByLabel('Event name').fill('Selected day event');
  await dialog.getByRole('button', { name: 'Save Item' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(`[data-day="${selected}"]`)).toContainText('Selected day event');

  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await add.click();
  await expect(date).toHaveValue(today);
});

test('overview shows the current total net worth from the budget', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const worth = page.locator('#stat-worth');
  await expect(worth).toHaveText('Not set');
  await page.getByRole('button', { name: 'Budget', exact: true }).click();
  await page.getByRole('button', { name: 'Net worth', exact: true }).click();
  await page.getByRole('button', { name: 'Set starting value' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Starting net worth').fill('1000');
  await dialog.getByLabel('Starting date').fill('2025-01-01');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const flip = page.locator('.budget-net-flip');
  await expect(flip).toHaveAttribute('aria-pressed', 'true');
  const budgetWorth = await flip.locator('.budget-net-back strong').innerText();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(worth).toHaveText(budgetWorth);
  await expect(page.getByText('Coming up in 7 days')).toHaveCount(0);
});

test('mobile calendar legend spans the grid and the day panel stays close', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const grid = page.locator('#calendar-grid');
  const legend = page.getByRole('group', { name: 'Calendar filters' });
  const anniversary = legend.locator('[data-calendar-filter="anniversary"]');
  const colors = legend.getByRole('button', { name: 'Calendar colours' });
  const clear = page.locator('#clear-day');
  const day = page.locator('.day-card');
  const gridBox = (await grid.boundingBox())!;
  const legendBox = (await legend.boundingBox())!;
  const clearBox = (await clear.boundingBox())!;
  const dayBox = (await day.boundingBox())!;
  expect(Math.abs(legendBox.x - gridBox.x)).toBeLessThan(1);
  expect(Math.abs(legendBox.width - gridBox.width)).toBeLessThan(1);
  const anniversaryBox = (await anniversary.boundingBox())!;
  const colorsBox = (await colors.boundingBox())!;
  expect(colorsBox.x).toBeGreaterThanOrEqual(anniversaryBox.x + anniversaryBox.width);
  expect(colorsBox.y).toBeLessThan(anniversaryBox.y + anniversaryBox.height);
  expect(colorsBox.width).toBe(44);
  const dot = colors.locator('.calendar-color-icon');
  const dotStyle = await dot.evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    return { animation: style.animationName, background: style.backgroundImage };
  });
  expect(dotStyle.animation).toBe('none');
  expect(dotStyle.background).toContain('conic-gradient');
  expect(dayBox.y - (clearBox.y + clearBox.height)).toBeGreaterThanOrEqual(12);
  expect(dayBox.y - (clearBox.y + clearBox.height)).toBeLessThanOrEqual(20);
  await expect(page.locator('.right-column')).toHaveCSS('border-top-width', '0px');
  await clear.focus();
  const monthBox = (await page.locator('#clear-month').boundingBox())!;
  const expandedDayBox = (await day.boundingBox())!;
  expect(expandedDayBox.y).toBeGreaterThanOrEqual(monthBox.y + monthBox.height);
});

test('calendar colours button follows the legend on narrow and desktop screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const legend = page.getByRole('group', { name: 'Calendar filters' });
  const anniversary = legend.locator('[data-calendar-filter="anniversary"]');
  const colors = legend.getByRole('button', { name: 'Calendar colours' });
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 850 });
    const last = (await anniversary.boundingBox())!;
    const button = (await colors.boundingBox())!;
    expect(button.x).toBeGreaterThanOrEqual(last.x + last.width);
    expect(button.y).toBeLessThan(last.y + last.height);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    const animation = await colors.locator('.calendar-color-icon').evaluate(
      (el) => getComputedStyle(el, '::before').animationName
    );
    expect(animation).toBe('calendar-colors');
  }
  await colors.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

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

test.describe('mobile clear controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('close after five idle seconds, restarting the timer after a touch or hold', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');
    await page.clock.install();
    const day = page.locator('#clear-day');
    const month = page.locator('#clear-month');
    await day.scrollIntoViewIfNeeded();
    await day.tap();
    await expect(day).toHaveAttribute('aria-expanded', 'true');
    await expect(month).not.toHaveAttribute('inert', '');
    await page.clock.runFor(4000);
    await day.tap();
    await page.clock.runFor(4000);
    await expect(day).toHaveAttribute('aria-expanded', 'true');

    await month.scrollIntoViewIfNeeded();
    const box = (await month.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
    });
    await page.clock.runFor(2000);
    await expect(day).toHaveAttribute('aria-expanded', 'true');
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.clock.runFor(4999);
    await expect(day).toHaveAttribute('aria-expanded', 'true');
    await page.clock.runFor(1);
    await expect(day).toHaveAttribute('aria-expanded', 'false');
    await expect(month).toHaveAttribute('inert', '');
    expect(await month.evaluate((element) => getComputedStyle(element).transitionProperty)).toContain('transform');
  });

  test('restores focus on timeout and keeps keyboard interaction accessible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');
    await page.clock.install();
    const day = page.locator('#clear-day');
    const month = page.locator('#clear-month');
    await day.tap();
    await expect(month).toHaveCSS('transition-duration', '0s');
    await month.focus();
    await page.clock.runFor(5000);
    await expect(day).toHaveAttribute('aria-expanded', 'false');
    await expect(day).toBeFocused();
    await day.blur();
    await day.focus();
    await page.keyboard.press('Tab');
    await expect(month).toBeFocused();
    await page.clock.runFor(6000);
    await expect(day).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(day).toHaveAttribute('aria-expanded', 'false');
    await expect(day).toBeFocused();
  });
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

test('browser fetches the protected manifest with its session cookie', async ({ page, context }) => {
  await context.addCookies([{ name: 'test_manifest_session', value: 'signed-in', url: 'http://127.0.0.1:5196' }]);
  const cookies: string[] = [];
  await page.route('**/manifest.webmanifest?v=5', async (route) => {
    const cookie = (await route.request().allHeaders()).cookie ?? '';
    cookies.push(cookie);
    if (!cookie.includes('test_manifest_session=signed-in')) {
      await route.fulfill({ status: 403, body: 'Session required' });
    } else {
      await route.continue();
    }
  });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const session = await context.newCDPSession(page);
  const result = await session.send('Page.getAppManifest');
  expect(result.errors).toEqual([]);
  expect(result.data).toContain('"name": "Leaf"');
  expect(cookies.length).toBeGreaterThan(0);
  expect(cookies.every((cookie) => cookie.includes('test_manifest_session=signed-in'))).toBe(true);
});

test('install icons are full-size Leaf renders on desktop and mobile', async ({ page }) => {
  const publicIcons = 'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/';
  for (const file of ['apple-touch-icon-v5.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png']) {
    await page.route(publicIcons + file, (route) => route.fulfill({
      path: fileURLToPath(new URL('../static/' + file, import.meta.url)),
      contentType: 'image/png',
      headers: { 'Access-Control-Allow-Origin': '*' }
    }));
  }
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
        img.crossOrigin = 'anonymous';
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
