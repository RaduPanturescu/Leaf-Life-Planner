import { test, expect } from '@playwright/test';

for (const mobile of [false, true]) {
  test(`investments preview and pet icon on ${mobile ? 'mobile' : 'desktop'}`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 375, height: 812 } : { width: 1280, height: 800 });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?preview=1');
    await page.waitForLoadState('networkidle');

    const menu = page.getByRole('button', { name: 'Menu' });
    if (mobile) await menu.click();
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    const investments = navigation.getByRole('button', { name: 'Investments', exact: true });
    const investmentsIcon = investments.locator('svg');
    await expect(investmentsIcon).toHaveAttribute('aria-hidden', 'true');
    await expect(investmentsIcon.locator('path')).toHaveAttribute('d', 'M3 17 9 11l4 3 8-8M16 6h5v5');
    await expect(navigation.locator('p.nav-label').filter({ hasText: 'YOUR FINANCES' })).toBeVisible();
    await expect(navigation.locator('[data-view="loan"] + [data-view="investments"]')).toHaveCount(1);
    const petIcon = navigation.getByRole('button', { name: 'Pets', exact: true }).locator('svg');
    await expect(petIcon).toHaveAttribute('aria-hidden', 'true');
    expect((await petIcon.boundingBox())!.width).toBeGreaterThan(18);

    await investments.click();
    if (mobile) await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('heading', { name: 'Investments', level: 1 })).toBeVisible();
    await expect(page.locator('#investments-view')).toContainText('Sign in to manage your portfolio.');
    await expect(page.locator('#list-count, #add-button, #heading-subtitle, #list-view')).toHaveCount(0);

    if (mobile) await menu.click();
    await expect(investments).toHaveAttribute('aria-current', 'page');
    await navigation.getByRole('button', { name: 'Pets', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pets', level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add pet' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      mobile ? 375 : 1280
    );
    expect(errors).toEqual([]);
  });
}
