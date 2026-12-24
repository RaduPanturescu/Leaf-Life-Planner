import { expect, test, type Page } from '@playwright/test';

const showcase = (page: Page) => page.locator('dialog.has-showcase');

async function checkActions(page: Page, completable: boolean) {
  const dialog = showcase(page);
  const actions = dialog.locator('.showcase-actions');
  const edit = actions.getByRole('button', { name: 'Edit', exact: true });
  const remove = actions.getByRole('button', { name: /Hold to delete/ });
  const complete = actions.getByRole('button', { name: /^Mark (in)?complete$/ });
  await expect(actions.locator('button')).toHaveCount(completable ? 3 : 2);
  await expect(edit).toHaveClass(/secondary/);
  if (completable) {
    await expect(complete).toHaveClass(/primary/);
    await expect(actions.locator('button')).toHaveText([/^Mark (in)?complete$/, 'Edit', 'Hold to delete']);
  } else {
    await expect(complete).toHaveCount(0);
    await expect(actions.locator('button')).toHaveText(['Edit', 'Hold to delete']);
  }
  for (const width of [1280, 390, 320, 280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const row = (await actions.boundingBox())!;
      const editBox = (await edit.boundingBox())!;
      const removeBox = (await remove.boundingBox())!;
      expect(Math.abs(removeBox.x + removeBox.width - row.x - row.width)).toBeLessThan(2);
      expect(removeBox.y).toBeGreaterThanOrEqual(editBox.y - 1);
      if (completable) {
        const completeBox = (await complete.boundingBox())!;
        expect(Math.abs(completeBox.x - row.x)).toBeLessThan(2);
        expect(Math.abs(completeBox.y - editBox.y)).toBeLessThan(2);
        expect(editBox.x).toBeGreaterThanOrEqual(completeBox.x + completeBox.width);
        expect(await complete.evaluate((element) => getComputedStyle(element).backgroundColor))
          .not.toBe(await edit.evaluate((element) => getComputedStyle(element).backgroundColor));
      } else {
        expect(Math.abs(editBox.x - row.x)).toBeLessThan(2);
      }
      const bounds = (await dialog.boundingBox())!;
      for (const box of [editBox, removeBox]) {
        expect(box.x).toBeGreaterThanOrEqual(bounds.x);
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      }
    }
  }
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
}

async function checkEditFocus(page: Page) {
  const dialog = showcase(page);
  const edit = dialog.locator('.showcase-actions').getByRole('button', { name: 'Edit', exact: true });
  await edit.click();
  const back = dialog.getByRole('button', { name: '← Back to details' });
  await expect(back).toBeFocused();
  await back.click();
  await expect(edit).toBeFocused();
}

test('task and shopping showcases group completion and edit before delete', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await expect(page.locator('.todo-row').filter({ hasText: 'Plan the week' })).not.toContainText('Personal');
  await page.getByRole('button', { name: 'View Plan the week' }).click();
  await expect(showcase(page).locator('.showcase-fact').filter({ has: page.getByText('List', { exact: true }) })).toHaveCount(0);
  await checkActions(page, true);
  await showcase(page).getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect(showcase(page).getByRole('button', { name: 'Mark incomplete', exact: true })).toHaveClass(/primary/);
  await checkActions(page, true);
  await checkEditFocus(page);
  await showcase(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(showcase(page).getByLabel('List', { exact: true })).toHaveCount(0);
  await showcase(page).getByRole('button', { name: 'Save Item' }).click();
  await page.locator('.todo-completed summary').click();
  await page.getByRole('button', { name: 'View Plan the week' }).click();
  await expect(showcase(page).locator('.showcase-fact').filter({ has: page.getByText('List', { exact: true }) })).toHaveCount(0);
  await showcase(page).getByRole('button', { name: 'Close details' }).click();

  await page.getByRole('navigation').getByRole('button', { name: 'Shopping' }).click();
  await page.getByRole('button', { name: 'View Pick up groceries' }).click();
  await checkActions(page, true);
  await checkEditFocus(page);
});

test('event and birthday showcases keep edit left and delete right', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.locator('.day-card').getByText('Coffee with Anna', { exact: true }).click();
  await checkActions(page, false);
  await checkEditFocus(page);
  await showcase(page).getByRole('button', { name: 'Close details' }).click();

  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await page.getByRole('button', { name: 'Add birthday' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel("Person's name").fill('Showcase birthday');
  await dialog.getByLabel('Birthday (DD/MM)').fill('01/01');
  await dialog.getByRole('button', { name: 'Save birthday' }).click();
  await page.locator('.birthday-person').filter({ hasText: 'Showcase birthday' }).click();
  await checkActions(page, false);
  await checkEditFocus(page);
});

test('budget and loan showcases preserve edit focus with delete on the right', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Budget').click();
  await button('Add transaction').click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Transaction name').fill('Showcase transaction');
  await dialog.getByLabel('Amount').fill('12');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page.locator('.budget-transaction').filter({ hasText: 'Showcase transaction' })
    .getByRole('button', { name: 'Edit' }).click();
  await checkActions(page, false);
  await checkEditFocus(page);
  await showcase(page).getByRole('button', { name: 'Close details' }).click();

  await button('Loans & mortgage').click();
  await button('Add property or loan').click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /Personal or other/ }).click();
  await dialog.getByLabel('Loan name').fill('Showcase loan');
  await button('Next').click();
  await dialog.getByLabel('Loan principal').fill('1200');
  await button('Next').click();
  await dialog.getByLabel('Annual interest rate').fill('0');
  await button('Next').click();
  await dialog.getByLabel('Term (years)').fill('1');
  for (let i = 0; i < 4; i++) await button('Next').click();
  await button('Skip').click();
  await button('Skip').click();
  await page.getByRole('article', { name: 'Showcase loan' }).getByRole('button', { name: 'Edit' }).click();
  await checkActions(page, false);
  await checkEditFocus(page);
});
