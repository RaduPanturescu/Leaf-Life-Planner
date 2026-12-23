import { test, expect } from '@playwright/test';

test('profile button opens the account page on desktop and mobile', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  for (const viewport of [{ width: 1280, height: 850 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    const profile = page.getByRole('button', { name: 'Open profile', exact: true });
    await profile.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profile');
    if (viewport.width < 600) await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  }
});

test('life admin add dialogs animate from their buttons, except with reduced motion', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this instanceof HTMLDialogElement && typeof options === 'object' && options?.duration === 230)
        this.dataset.originAnimation = 'true';
      return animate.call(this, keyframes, options);
    };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const dialog = page.getByRole('dialog');
  for (const [view, add] of [
    ['Documents', 'Add document'],
    ['Vehicles', 'Add vehicle'],
    ['Medication', 'Add new'],
    ['Pets', 'Add pet']
  ]) {
    await page.getByRole('button', { name: 'Menu' }).click();
    await nav.getByRole('button', { name: view, exact: true }).click();
    await page.getByRole('button', { name: add, exact: true }).evaluate((button: HTMLButtonElement) => {
      button.blur();
      button.click();
    });
    await expect(dialog).toHaveAttribute('data-origin-animation', 'true');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Add pet', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('data-origin-animation');
  await page.keyboard.press('Escape');
  for (const [view, add] of [['Budget', 'Add transaction'], ['Loans & mortgage', 'Add property or loan']]) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByRole('button', { name: 'Menu' }).click();
    await nav.getByRole('button', { name: view, exact: true }).click();
    await page.getByRole('button', { name: add, exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog).not.toHaveAttribute('data-origin-animation');
    await page.keyboard.press('Escape');
  }
});

test('the logo animation can be replayed and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const logo = page.getByRole('button', { name: 'Animate Leaf logo' });
  const leaf = logo.locator('.brand-leaf-left');
  await logo.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => leaf.evaluate((el) => el.getAnimations().length)).toBe(1);
  await logo.click();
  await expect.poll(() => leaf.evaluate((el) => el.getAnimations().length)).toBe(1);
  await expect.poll(() => leaf.evaluate((el) => el.getAnimations().length), { timeout: 5000 }).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await logo.click();
  expect(await leaf.evaluate((el) => el.getAnimations().length)).toBe(0);
  expect(await logo.locator('.brand-icon').evaluate((el) => el.getAnimations().length)).toBe(0);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'Menu' }).click();
  await logo.click();
  await expect.poll(() => leaf.evaluate((el) => el.getAnimations().length)).toBe(1);
});

test.describe('touch calendar', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  test('dragging a chip moves it and a tap still edits', async ({ page }) => {
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');
    const chip = page.locator('.chip').filter({ hasText: 'Coffee with Anna' });
    await chip.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const index = await page
      .locator('.calendar-day.selected')
      .evaluate((el) => Array.from(el.parentElement!.children).indexOf(el));
    const target = page.locator('.calendar-day').nth(index % 7 === 6 ? index - 1 : index + 1);
    const from = (await chip.boundingBox())!;
    const to = (await target.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }]
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height / 2 }]
    });
    await expect(target).toHaveClass(/drop-target/);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(target).toContainText('Coffee with Anna');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await chip.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});

test('a calendar item can be moved twice before its first save returns', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1200 });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const title = 'Quick move ' + Date.now();
  const dialog = page.getByRole('dialog');
  const chip = page.locator('.calendar-entry').filter({ hasText: title });
  const targets = page.locator('.calendar-day:not(.outside):not(.selected)');
  const gate = Promise.withResolvers<void>();
  let requests = 0;
  await page.route('**/action', async (route) => {
    requests++;
    await gate.promise;
    await route.continue();
  });
  const stat = page.locator('.stat strong .odometer').first();
  const initial = Number(await stat.textContent());
  await page.getByRole('button', { name: 'Add to this day' }).click();
  await dialog.getByLabel('Event name', { exact: true }).fill(title);
  await dialog.getByRole('button', { name: 'Save Item', exact: true }).click();
  await expect(stat).toHaveText(String(initial + 1));
  await expect(stat.locator('.digit[data-old]').first()).toHaveCSS('display', 'block');
  await expect(chip).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  for (const index of [0, 1]) {
    const target = targets.nth(index);
    await chip.hover();
    const box = (await target.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
    await expect(page.locator('.drag-preview')).toContainText(title);
    await expect(target).toHaveClass(/drop-target/);
    await page.mouse.up();
    await expect(dialog).toHaveCount(0);
    await expect(target).toContainText(title);
    await expect(page.locator('.drag-preview')).toHaveCount(0);
  }
  expect(requests).toBe(1);
  gate.resolve();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  expect(requests).toBe(3);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await expect(targets.nth(1)).toContainText(title);
});

test('a rejected upload rolls back and the editor recovers its draft and photo', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const title = 'Saved photo ' + Date.now();
  const editor = page.getByRole('dialog');
  const person = page.locator('.birthday-person').filter({ hasText: title });
  const gate = Promise.withResolvers<void>();
  await page.route(
    '**/action',
    async (route) => {
      await gate.promise;
      await route.fulfill({ status: 400, json: { message: 'No space for this image.' } });
    },
    { times: 1 }
  );
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await page.getByRole('button', { name: 'Add birthday' }).click();
  await editor.getByLabel("Person's name").fill(title);
  await editor.getByLabel('Birthday', { exact: true }).fill('2000-02-29');
  const image = await page.screenshot();
  await editor
    .locator('input[type=file]')
    .setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: image });
  await editor.getByRole('button', { name: 'Save birthday', exact: true }).click();
  await expect(person.locator('img')).toHaveAttribute('src', /^blob:/);
  gate.resolve();
  await expect(page.getByRole('alert')).toContainText('No space');
  await expect(person).toHaveCount(0);
  await page.getByRole('button', { name: 'Review edit' }).click();
  await expect(editor.getByLabel("Person's name")).toHaveValue(title);
  await expect(editor.getByAltText('Preview attachment')).toBeVisible();
  await editor.getByRole('button', { name: 'Save birthday', exact: true }).click();
  await expect(person.locator('img')).toHaveAttribute('src', /^\/file\//);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
