import { test, expect } from '@playwright/test';

test('page waves remain subtle, non-interactive and still under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const background = page.locator('.page-waves');
  const waves = () => background.evaluate((element) => {
    const style = getComputedStyle(element);
    const image = getComputedStyle(element, '::before');
    return {
      image: image.backgroundImage,
      opacity: Number(style.opacity),
      animation: image.animationName,
      pointerEvents: style.pointerEvents,
      left: style.left
    };
  });
  for (const mobile of [false, true]) {
    await page.setViewportSize(mobile ? { width: 375, height: 812 } : { width: 1280, height: 850 });
    for (const dark of [false, true]) {
      const style = await waves();
      expect(style.image).toContain('/page-waves.svg');
      expect(style.opacity).toBeGreaterThan(0);
      expect(style.opacity).toBeLessThan(0.3);
      expect(style.animation).toBe('page-waves');
      expect(style.pointerEvents).toBe('none');
      expect(style.left).toBe(mobile ? '0px' : '220px');
      await page.getByRole('button', { name: dark ? 'Light mode' : 'Dark mode' }).click();
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await waves()).animation).toBe('none');
  await page.getByRole('button', { name: 'Open profile', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profile');
});

test('five distinct background waves drift independently and respect reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/page-waves.svg');
  const paths = page.locator('svg > g > path');
  await expect(paths).toHaveCount(5);
  const attributes = await paths.evaluateAll((elements) => elements.map((element) => {
    const style = getComputedStyle(element);
    return {
      path: element.getAttribute('d'),
      duration: style.animationDuration,
      delay: style.animationDelay,
      animation: style.animationName
    };
  }));
  expect(new Set(attributes.map(({ path }) => path)).size).toBe(5);
  expect(new Set(attributes.map(({ duration }) => duration)).size).toBe(5);
  expect(new Set(attributes.map(({ delay }) => delay)).size).toBeGreaterThan(1);
  expect(attributes.every(({ animation }) => animation === 'drift')).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of await paths.all()) await expect(path).toHaveCSS('animation-name', 'none');
});

test('vehicle and loan navigation icons stay visible across themes and screen sizes', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const vehicle = nav.getByRole('button', { name: 'Vehicles' });
  const loan = nav.getByRole('button', { name: 'Loans & mortgage' });
  for (const mobile of [false, true]) {
    await page.setViewportSize(mobile ? { width: 375, height: 812 } : { width: 1280, height: 850 });
    for (const dark of [false, true]) {
      if (mobile) await page.getByRole('button', { name: 'Menu' }).click();
      for (const [button, stroke] of [[vehicle, '1.8'], [loan, '2.2']] as const) {
        const icon = button.locator('svg');
        await expect(icon).toBeVisible();
        await expect(icon).toHaveAttribute('aria-hidden', 'true');
        await expect(icon).toHaveAttribute('stroke-width', stroke);
        await expect(icon).toHaveCSS('width', '18px');
        await expect(icon).toHaveCSS('height', '18px');
      }
      if (mobile) await page.getByRole('button', { name: 'Close navigation' }).click();
      await page.getByRole('button', { name: dark ? 'Light mode' : 'Dark mode' }).click();
    }
  }
  await page.getByRole('button', { name: 'Menu' }).click();
  await vehicle.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vehicles');
  await page.getByRole('button', { name: 'Menu' }).click();
  await loan.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Loans & mortgage');
});

test('main theme, account preference and mobile calendar', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(20, 23, 24)');
  await expect(page.locator('.sidebar')).toHaveCSS('background-color', 'rgb(23, 27, 28)');
  await expect(page.locator('.sidebar')).toHaveCSS('width', '220px');
  await expect(page.locator('.calendar-day.selected')).toHaveCSS('background-color', 'rgb(32, 43, 59)');
  await expect(page.locator('.nav-item.active')).toHaveCSS('border-left-color', 'rgb(128, 167, 251)');
  for (const [view, name] of [
    ['calendar', 'Overview'],
    ['budget', 'Budget'],
    ['todo', 'To-do lists'],
    ['loan', 'Loans & mortgage']
  ] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.screenshot({ path: '.wrangler/svelte-' + view + '.png', animations: 'disabled' });
  }
  await page.getByRole('button', { name: 'Light mode' }).click();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.locator('.sidebar')).not.toBeInViewport();
  await page.screenshot({ path: '.wrangler/phone-light.png', animations: 'disabled' });
});
