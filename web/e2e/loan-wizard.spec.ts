import { test, expect } from '@playwright/test';

test.use({ hasTouch: true });

for (const viewport of [
  { width: 320, height: 812 },
  { width: 375, height: 812 },
  { width: 768, height: 950 },
  { width: 1320, height: 950 }
]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`loan wizards and information controls at ${viewport.width}px in ${theme} mode`, async ({
      page
    }) => {
      await page.setViewportSize({ width: 1320, height: 950 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/?preview=1');
      await page.waitForLoadState('networkidle');
      if (theme === 'dark') await page.getByRole('button', { name: 'Dark mode' }).click();
      await page.getByRole('button', { name: 'Loans & mortgage' }).click();
      await page.setViewportSize(viewport);

      for (const type of ['Loan', 'Mortgage']) {
        await page.getByRole('button', { name: 'Add property or loan' }).click();
        const wizard = page.getByRole('dialog');
        const actions = wizard.locator('.loan-dialog-actions');
        const checkActions = async () => {
          const row = (await actions.boundingBox())!;
          const cancel = (await wizard.getByRole('button', { name: 'Cancel' }).boundingBox())!;
          const nav = (await wizard.locator('.loan-wizard-navigation').boundingBox())!;
          expect(Math.abs(cancel.x - row.x)).toBeLessThan(1);
          expect(Math.abs(nav.x + nav.width - row.x - row.width)).toBeLessThan(1);
          expect(nav.x).toBeGreaterThanOrEqual(cancel.x + cancel.width);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
            viewport.width
          );
        };
        await checkActions();
        await wizard.getByRole('radio', { name: new RegExp('^' + type) }).click();

        const fields: Record<string, string> = {
          title: `Wizard ${type}`,
          principal: '100000',
          property_price: '150000',
          interest: '4',
          monthly_rent: '1000'
        };
        while (true) {
          await checkActions();
          for (const [name, value] of Object.entries(fields)) {
            const input = wizard.locator(`input[name="${name}"]`);
            if (await input.count()) await input.fill(value);
          }
          const save = wizard.getByRole('button', { name: 'Save analysis' });
          if (await save.isVisible()) {
            await save.click();
            break;
          }
          await wizard.getByRole('button', { name: 'Next', exact: true }).click();
        }
        await expect(wizard).toBeHidden();
        const loan = page.getByRole('article', { name: `Wizard ${type}` });
        await expect(loan).toBeVisible();
        const breakdown = loan.getByText('Monthly cost breakdown');
        if (type === 'Mortgage') {
          await expect(breakdown).toBeVisible();
          await breakdown.click();
          await expect(loan.locator('.loan-cost-row')).toHaveCount(6);
          await expect(loan.getByText('Estimated rent minus monthly costs')).toBeVisible();
        } else {
          await expect(breakdown).toHaveCount(0);
        }
        await loan.getByText('Interest details').click();
        if (type === 'Mortgage') await loan.getByText('Rental analysis').click();
        const info = loan.locator('.loan-info');
        const labels = ['Cash to close', 'Loan-to-value'];
        const rentalExplanations: Record<string, RegExp> = {
          'Gross yield': /rent.*property price.*before any costs/i,
          'Operating yield': /rent minus running costs.*property price.*loan payments are not included/i,
          'Cash-on-cash': /loan payments and running costs.*paid upfront.*shows 0%/i
        };
        if (type === 'Mortgage') labels.push('Gross yield', 'Operating yield', 'Cash-on-cash');
        await expect(info).toHaveCount(labels.length);
        for (const label of labels) {
          const summary = loan.getByLabel('About ' + label);
          const text = summary.locator('..').locator('p');
          if (rentalExplanations[label]) {
            await expect(text).toHaveText(rentalExplanations[label]);
            await expect(text).toContainText('Higher is generally better');
          }
          await summary.hover();
          await expect(text).toBeVisible();
          const iconBox = (await summary.boundingBox())!;
          const tooltipBox = (await text.boundingBox())!;
          expect(tooltipBox.y - (iconBox.y + iconBox.height)).toBeGreaterThanOrEqual(4);
          expect(tooltipBox.y - (iconBox.y + iconBox.height)).toBeLessThanOrEqual(10);
          expect(tooltipBox.x).toBeLessThanOrEqual(iconBox.x + iconBox.width / 2);
          expect(tooltipBox.x + tooltipBox.width).toBeGreaterThanOrEqual(iconBox.x + iconBox.width / 2);
          await page.mouse.move(iconBox.x + iconBox.width / 2, tooltipBox.y + 2, { steps: 8 });
          await expect(text).toBeVisible();
          await page.mouse.move(0, 0);
          await expect(text).toBeHidden();
          await summary.focus();
          await page.keyboard.press('Enter');
          await expect(text).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(text).toBeHidden();
          await summary.tap();
          await expect(text).toBeVisible();
          const box = (await text.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
          await loan.getByRole('heading', { name: `Wizard ${type}` }).tap();
          await expect(text).toBeHidden();
        }
        const chart = loan.getByRole('group', { name: 'Chart period' });
        const header = loan.locator('.loan-property-head');
        await expect(header.getByRole('group', { name: 'Chart period' })).toBeVisible();
        await expect(header.getByRole('heading', { name: `Wizard ${type}` })).toBeVisible();
        await expect(header.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
        await expect(header.getByRole('button', { name: /Hold to delete/ })).toBeVisible();
        await expect(loan.getByText('Principal vs. interest')).toHaveCount(0);
        await expect(loan.getByText('Estimated full loan')).toHaveCount(0);
        await expect(loan.locator('.loan-chart-caption')).toHaveCount(0);
        const switchBox = (await chart.boundingBox())!;
        const actionsBox = (await header.locator('.loan-property-actions').boundingBox())!;
        expect(
          switchBox.x + switchBox.width <= actionsBox.x ||
            switchBox.y + switchBox.height <= actionsBox.y
        ).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          viewport.width
        );
        const buttons = chart.getByRole('button');
        await expect(buttons).toHaveText(['Full loan', 'Next payment']);
        await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'true');
        await expect(loan.getByRole('group', { name: 'Full loan principal and interest breakdown' })).toBeVisible();
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await buttons.nth(1).click();
        await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
        await expect(loan.locator('.loan-chart-caption')).toContainText('Next: installment');
        const marker = chart.locator('.loan-chart-marker');
        await expect(marker).toHaveCount(1);
        const widths = await marker.evaluate((node) =>
          (node.getAnimations()[0].effect as KeyframeEffect)
            .getKeyframes()
            .map((frame) => Number.parseFloat(String(frame.width)))
        );
        expect(widths[1]).toBeGreaterThan(widths[0]);
        expect(widths[1]).toBeGreaterThan(widths[2]);
        await expect(marker).toHaveCount(0);
        await buttons.nth(0).click();
        await expect(marker).toHaveCount(1);
        await expect(loan.locator('.loan-chart-caption')).toHaveCount(0);
        const positions = await marker.evaluate((node) =>
          (node.getAnimations()[0].effect as KeyframeEffect)
            .getKeyframes()
            .map((frame) => Number.parseFloat(String(frame.left)))
        );
        expect(positions[2]).toBeLessThan(positions[0]);
        await expect(marker).toHaveCount(0);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await buttons.nth(1).click();
        await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
        await expect(marker).toHaveCount(0);
        await buttons.nth(0).focus();
        await page.keyboard.press('Enter');
        await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'true');
        await expect(loan.locator('.loan-chart-caption')).toHaveCount(0);
      }
    });
  }
}
