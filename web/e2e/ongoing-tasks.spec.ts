import { expect, test, type Locator, type Page } from '@playwright/test';

const drawer = (page: Page) => page.getByRole('dialog', { name: 'Day details' });
const editor = (page: Page) => page.locator('#item-dialog');

async function dragTo(page: Page, handle: Locator, hour: number, minute: number) {
  const row = drawer(page).locator(`[data-hour="${String(hour).padStart(2, '0')}"] .day-hour-items`);
  await handle.scrollIntoViewIfNeeded();
  const source = (await handle.boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2 + 8, source.y + source.height / 2 + 8);
  const body = drawer(page).locator('.day-drawer-body');
  const viewport = (await body.boundingBox())!;
  await page.mouse.move(source.x + source.width / 2 + 8, viewport.y + viewport.height - 20);
  await expect.poll(async () => {
    const target = (await row.boundingBox())!;
    return target.y + minute / 60 * target.height < viewport.y + viewport.height - 60;
  }, { timeout: 10000 }).toBe(true);
  await page.mouse.move(source.x + source.width / 2 + 8, viewport.y + viewport.height / 2);
  await row.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const target = (await row.boundingBox())!;
  await page.mouse.move(Math.max(target.x + 25, source.x + source.width / 2), target.y + minute / 60 * target.height + 2, { steps: 10 });
  const settled = (await row.boundingBox())!;
  await page.mouse.move(Math.max(settled.x + 25, source.x + source.width / 2), settled.y + minute / 60 * settled.height + 2);
  await page.mouse.up();
}

test('ongoing tasks retain independent numbered schedules until all are completed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const title = `Ongoing task ${Date.now()}`;
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill(title);
  await expect(editor(page).getByLabel('Due date')).toHaveValue('');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Ongoing' })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  const side = page.locator('.ongoing-section');
  await expect(side.getByRole('button', { name: `View ${title}` })).toBeVisible();
  await page.locator('.calendar-day.selected .date-number').click();
  const panel = drawer(page);
  const handle = panel.getByRole('button', { name: `Schedule ${title}; drag to a time or use arrow keys` });
  await expect(handle).toBeVisible();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await expect(panel.locator('.day-timed-entry').filter({ hasText: title })).toHaveCount(1);
  await expect(panel.getByRole('button', { name: `Mark complete ${title} scheduled occurrence`, exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: `View ${title} scheduled occurrence`, exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: `Mark complete ${title}`, exact: true })).toBeVisible();
  await expect(panel.locator('.day-timed-entry').filter({ hasText: title }).locator('.occurrence-number')).toHaveCount(0);
  await handle.focus();
  await page.keyboard.press('Shift+ArrowDown');
  const blocks = panel.locator('.day-timed-entry').filter({ hasText: title });
  await expect(blocks).toHaveCount(2);
  await expect(page.locator('.ticker-message').filter({ hasText: title }).first()).toContainText('1/2');
  await expect(page.locator('.ticker-message').filter({ hasText: title }).nth(1)).toContainText('2/2');
  await expect(blocks.nth(0)).toContainText('09:15–10:15');
  await expect(blocks.nth(1)).toContainText('10:00–11:00');
  await blocks.nth(1).getByRole('button', { name: `View ${title} occurrence 2 of 2` }).click();
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Duration', { exact: true }).fill('0045');
  await expect(editor(page).getByLabel('Duration', { exact: true })).toHaveValue('00:45');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await expect(blocks.nth(1)).toContainText('10:00–10:45');
  await expect(panel.locator('.day-drawer-untimed').filter({ hasText: title })
    .getByRole('button', { name: `Mark complete ${title}` })).toBeDisabled();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(panel.locator('.day-drawer-untimed').filter({ hasText: title })
    .getByRole('button', { name: `Mark complete ${title}` })).toBeDisabled();
  await dragTo(page, handle, 12, 0);
  await expect(blocks).toHaveCount(1);
  await expect(blocks.first()).toContainText('12:00–13:00');
  await expect(page.locator('.sync-status')).toHaveCount(0);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.calendar-day.selected .date-number').click();
  await expect(blocks).toHaveCount(2);
  await blocks.nth(0).getByRole('button', { name: `View ${title} occurrence 1 of 3` }).click();
  await editor(page).getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect(editor(page).getByRole('button', { name: 'Mark incomplete', exact: true })).toBeVisible();
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Task details').fill('Keep occurrence completion while editing.');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await expect(blocks.nth(0).getByRole('button', { name: `Mark incomplete ${title} occurrence 1 of 3` })).toBeVisible();
  await expect(handle).toBeVisible();
  await blocks.nth(1).getByRole('button', { name: `Mark complete ${title} occurrence 2 of 3` }).click();
  await expect(handle).toBeVisible();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(blocks).toHaveCount(1);
  await blocks.first().getByRole('button', { name: `Mark complete ${title} occurrence 3 of 3` }).click();
  await expect(handle).toHaveCount(0);
  await expect(blocks.first().getByRole('button', { name: `Mark incomplete ${title} occurrence 3 of 3` })).toBeVisible();
  await panel.getByRole('button', { name: 'Close day details' }).click();
  await expect(side.getByRole('button', { name: `View ${title}` })).toHaveCount(0);
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  const completed = page.locator('.todo-completed');
  await completed.locator('summary').click();
  await expect(completed.getByRole('button', { name: `View ${title}` })).toBeVisible();
  await completed.getByRole('button', { name: `Mark incomplete ${title}` }).click();
  await expect(page.getByRole('heading', { name: 'Ongoing' })).toBeVisible();
  await expect(page.getByRole('button', { name: `View ${title}` })).toBeVisible();
});

test('overview orders events, tasks and ongoing tasks around empty days', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill('Always ongoing');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  const event = page.locator('.calendar-entry.event').filter({ hasText: 'Coffee with Anna' });
  await event.locator('..').locator('.date-number').click();
  await drawer(page).getByRole('button', { name: 'Close day details' }).click();
  const headings = page.locator('.day-card .day-section-title');
  await expect(headings).toHaveText(['Events', 'Tasks', 'Ongoing tasks']);
  await expect(page.locator('.ongoing-section')).toContainText('Always ongoing');
  await event.locator('..').locator('.date-number').click();
  await drawer(page).getByRole('button', { name: 'Next day' }).click();
  await drawer(page).getByRole('button', { name: 'Close day details' }).click();
  await expect(headings).toHaveText(['Ongoing tasks', 'Events', 'Tasks']);
  await expect(page.locator('.ongoing-section')).toContainText('Always ongoing');
});

test('three same-day occurrences are numbered by time and complete independently', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill('Three sessions');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await page.locator('.calendar-day.selected .date-number').click();
  const panel = drawer(page);
  const handle = panel.getByRole('button', { name: /Schedule Three sessions/ });
  for (const key of ['ArrowDown', 'Shift+ArrowDown', 'ArrowUp']) {
    await handle.focus();
    await page.keyboard.press(key);
  }
  const blocks = panel.locator('.day-timed-entry').filter({ hasText: 'Three sessions' });
  await expect(blocks).toHaveCount(3);
  for (const [index, time] of ['08:45–09:45', '09:15–10:15', '10:00–11:00'].entries()) {
    const block = blocks.nth(index);
    await expect(block).toContainText(time);
    await expect(block.locator('.occurrence-number')).toHaveText(`${index + 1}/3`);
  }
  for (const number of [2, 1]) {
    await panel.getByRole('button', { name: `Mark complete Three sessions occurrence ${number} of 3` }).click();
    await expect(handle).toBeVisible();
  }
  await panel.getByRole('button', { name: 'Mark complete Three sessions occurrence 3 of 3' }).click();
  await expect(handle).toHaveCount(0);
});

test('occurrence indicators count across days in the drawer, day card and calendar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill('Five sessions');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await page.locator('.calendar-day.selected .date-number').click();
  const panel = drawer(page);
  for (let i = 0; i < 10; i++) await panel.getByRole('button', { name: 'Next day' }).click();
  const handle = panel.getByRole('button', { name: /Schedule Five sessions/ });
  const blocks = panel.locator('.day-timed-entry').filter({ hasText: 'Five sessions' });
  for (const [index, key] of ['ArrowUp', 'ArrowDown', 'Shift+ArrowDown'].entries()) {
    await handle.focus();
    await page.keyboard.press(key);
    await expect(blocks).toHaveCount(index + 1);
  }
  await panel.getByRole('button', { name: 'Next day' }).click();
  for (const [index, key] of ['ArrowUp', 'ArrowDown'].entries()) {
    await handle.focus();
    await page.keyboard.press(key);
    await expect(blocks).toHaveCount(index + 1);
  }
  for (const [index, number] of [4, 5].entries()) {
    await expect(blocks.nth(index).locator('.occurrence-number')).toHaveText(`${number}/5`);
    await expect(blocks.nth(index).getByRole('button', { name: `View Five sessions occurrence ${number} of 5` })).toBeVisible();
    await expect(blocks.nth(index).getByRole('button', { name: `Move Five sessions occurrence ${number} of 5; drag to a time or use arrow keys` })).toBeVisible();
  }
  await panel.getByRole('button', { name: 'Previous day' }).click();
  for (const [index, number] of [1, 2, 3].entries())
    await expect(blocks.nth(index).locator('.occurrence-number')).toHaveText(`${number}/5`);
  await panel.getByRole('button', { name: 'Next day' }).click();
  await panel.getByRole('button', { name: 'Close day details' }).click();
  const card = page.locator('.day-card .day-section').filter({ has: page.getByRole('heading', { name: 'Tasks', exact: true }) });
  await expect(card.getByRole('button', { name: 'View Five sessions occurrence 4 of 5' })).toContainText('4/5');
  await expect(card.getByRole('button', { name: 'View Five sessions occurrence 5 of 5' })).toContainText('5/5');
  const chips = page.locator('.calendar-day.selected .calendar-entry').filter({ hasText: 'Five sessions' });
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(0)).toHaveAccessibleName(/Five sessions occurrence 4 of 5/);
  await expect(chips.nth(0)).toContainText('4/5');
  await expect(chips.nth(1)).toHaveAccessibleName(/Five sessions occurrence 5 of 5/);
  await expect(chips.nth(1)).toContainText('5/5');
});

test('clearing a day completes only that day’s ongoing occurrences', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill('Clear day task');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await page.locator('.calendar-day.selected .date-number').click();
  const panel = drawer(page);
  const handle = panel.getByRole('button', { name: /Schedule Clear day task/ });
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await panel.getByRole('button', { name: 'Previous day' }).click();
  const clear = panel.getByRole('button', { name: /Hold to clear day/ });
  page.once('dialog', (dialog) => dialog.accept());
  await clear.dispatchEvent('click', { detail: 0 });
  await expect(panel.getByRole('button', { name: 'Mark incomplete Clear day task occurrence 1 of 2' })).toBeVisible();
  await expect(handle).toBeVisible();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(panel.getByRole('button', { name: 'Mark complete Clear day task occurrence 2 of 2' })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await clear.dispatchEvent('click', { detail: 0 });
  await expect(handle).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Mark incomplete Clear day task occurrence 2 of 2' })).toBeVisible();
});

test('completing an ongoing task retains past history, removes future slots and supports undo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill('History task');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await page.locator('.calendar-day.selected .date-number').click();
  const panel = drawer(page);
  const handle = panel.getByRole('button', { name: /Schedule History task/ });
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  const block = panel.locator('.day-timed-entry').filter({ hasText: 'History task' });
  await block.getByRole('button', { name: 'Mark complete History task occurrence 2 of 2' }).click();
  await expect(handle).toBeVisible();
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await block.getByRole('button', { name: 'Mark complete History task occurrence 1 of 2' }).click();
  await expect(handle).toHaveCount(0);
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(block).toHaveCount(0);
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await block.getByRole('button', { name: 'View History task scheduled occurrence', exact: true }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await editor(page).getByRole('button', { name: /Hold to remove this occurrence/ }).dispatchEvent('click', { detail: 0 });
  await expect(editor(page)).toBeHidden();
  await expect(handle).toBeVisible();
  await expect(block).toHaveCount(0);
  await panel.locator('.day-drawer-untimed').filter({ hasText: 'History task' })
    .getByRole('button', { name: 'Mark complete History task', exact: true }).click();
  await expect(handle).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Mark incomplete History task', exact: true })).toBeVisible();
});

test('removing the last incomplete occurrence preserves completed occurrences on other days', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const title = `Remove occurrence ${Date.now()}`;
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill(title);
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await page.locator('.calendar-day.selected .date-number').click();
  const panel = drawer(page);
  const handle = panel.getByRole('button', { name: `Schedule ${title}; drag to a time or use arrow keys` });
  const block = panel.locator('.day-timed-entry').filter({ hasText: title });

  await panel.getByRole('button', { name: 'Previous day' }).click();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await block.getByRole('button', { name: `Mark complete ${title} occurrence 3 of 3` }).click();
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await block.getByRole('button', { name: `Mark complete ${title} occurrence 1 of 3` }).click();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await block.getByRole('button', { name: `View ${title} occurrence 2 of 3` }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await editor(page).getByRole('button', { name: /Hold to remove this occurrence/ }).dispatchEvent('click', { detail: 0 });
  await expect(editor(page)).toBeHidden();
  await expect(block).toHaveCount(0);
  await expect(handle).toHaveCount(0);
  await expect(page.locator('.sync-status')).toHaveCount(0);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.locator('.calendar-day.selected .date-number').click();
  await expect(block).toHaveCount(0);
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await expect(block.getByRole('button', { name: `Mark incomplete ${title} occurrence 1 of 2` })).toBeVisible();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(block.getByRole('button', { name: `Mark incomplete ${title} occurrence 2 of 2` })).toBeVisible();
});
