import { expect, test, type Page } from '@playwright/test';

const drawer = (page: Page) => page.getByRole('dialog', { name: 'Day details' });
const editor = (page: Page) => page.locator('#item-dialog');

async function addTask(page: Page, title: string, date = '', time = '', duration = '') {
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill(title);
  if (date) await editor(page).getByLabel('Due date').fill(date);
  if (time) await editor(page).getByLabel('Start time').fill(time);
  if (duration) await editor(page).getByLabel('Duration').fill(duration);
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
}

async function openToday(page: Page) {
  await page.locator('.calendar-day.selected .date-number').click();
  await expect(drawer(page)).toBeVisible();
}

test('mouse and keyboard resize timed tasks, including midnight and duration bounds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  const title = `Resize task ${Date.now()}`;
  await addTask(page, title, today, '09:00', '00:17');
  await openToday(page);
  const panel = drawer(page);
  const block = panel.locator('.day-timed-entry').filter({ hasText: title });
  const handle = block.getByRole('button', { name: `Resize ${title}`, exact: false });
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const taskBox = (await block.boundingBox())!;
  expect(box.width).toBeGreaterThan(taskBox.width - 5);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 25, { steps: 4 });
  await expect(panel.locator('.day-drop-marker')).toContainText('00:47');
  await page.mouse.up();
  await expect(block).toContainText('09:00–09:47');
  await handle.focus();
  await page.keyboard.press('Shift+ArrowUp');
  await expect(block).toContainText('09:00–09:15');
  await expect(handle).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(block).toContainText('09:00–09:15');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(block).toContainText('09:00–10:15');

  await block.getByRole('button', { name: `View ${title}` }).click();
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Start time').fill('23:45');
  await editor(page).getByLabel('Duration').fill('23:45');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(block).toContainText('00:00–23:30');
  await handle.focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(block).toContainText('00:00–23:45');
  await expect(handle).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(block).toContainText('00:00–23:45');
  await page.keyboard.press('ArrowUp');
  await expect(block).toContainText('00:00–23:30');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(block).toContainText('00:00–23:30');
  await block.getByRole('button', { name: `View ${title}` }).click();
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Duration').fill('00:30');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(block).toContainText('00:00–00:15');
  await handle.focus();
  await page.keyboard.press('ArrowUp');
  await expect(block).toHaveCount(0);
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await expect(block).toContainText('23:45–24:00');
});

test('ongoing occurrence resize preserves other slots and survives reload', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const title = `Resize ongoing ${Date.now()}`;
  await addTask(page, title);
  await openToday(page);
  const panel = drawer(page);
  const schedule = panel.getByRole('button', { name: `Schedule ${title}; drag to a time or use arrow keys` });
  await schedule.focus();
  await page.keyboard.press('ArrowDown');
  const blocks = panel.locator('.day-timed-entry').filter({ hasText: title });
  await expect(blocks).toHaveCount(1);
  await schedule.focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(blocks).toHaveCount(2);
  const handle = blocks.nth(1).getByRole('button', { name: `Resize ${title}`, exact: false });
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await expect(blocks.nth(0)).toContainText('09:15–10:15');
  await expect(blocks.nth(1)).toContainText('10:00–11:15');
  await expect(handle).toBeFocused();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  await expect(blocks.nth(0)).toContainText('09:15–10:15');
  await expect(blocks.nth(1)).toContainText('10:00–11:15');
});

test('a timed task without a stored duration can be resized', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const date = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  const title = `Legacy timed task ${Date.now()}`;
  let account = '';
  await page.route('**/action', async (route) => {
    account = route.request().headers()['x-leaf-account'];
    await route.continue();
  }, { times: 1 });
  await addTask(page, `${title} setup`, date);
  expect(account).not.toBe('');
  const response = await page.request.post('/action', {
    headers: { origin: new URL(page.url()).origin, 'x-leaf-account': account },
    multipart: {
      command: JSON.stringify({
        op: 'save', keep: [],
        item: { kind: 'todo', title, date, priority: 'medium', completed: false, notes: '', details: { time: '09:00' } }
      })
    }
  });
  expect(response.ok(), await response.text()).toBe(true);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  const block = drawer(page).locator('.day-timed-entry').filter({ hasText: title });
  const handle = block.getByRole('button', { name: `Resize ${title}; duration 00:15; drag or use arrow keys` });
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await expect(block).toContainText('09:00–09:30');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  await expect(block).toContainText('09:00–09:30');
});

test('dragging at the bottom extends a task past midnight to 24 hours', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await addTask(page, 'All-day resize', today, '12:00', '01:00');
  await openToday(page);
  const panel = drawer(page);
  const block = panel.locator('.day-timed-entry').filter({ hasText: 'All-day resize' });
  const handle = block.getByRole('button', { name: 'Resize All-day resize', exact: false });
  await handle.scrollIntoViewIfNeeded();
  await handle.evaluate((element) => {
    const body = element.closest('.day-drawer-body')!;
    const bounds = body.getBoundingClientRect();
    body.scrollTop += element.getBoundingClientRect().top - (bounds.top + bounds.height / 2);
  });
  const source = (await handle.boundingBox())!;
  const bounds = (await panel.locator('.day-drawer-body').boundingBox())!;
  const x = source.x + source.width / 2;
  await page.mouse.move(x, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, bounds.y + bounds.height - 15, { steps: 5 });
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 24:00', { timeout: 20000 });
  await page.mouse.move(x, bounds.y + bounds.height + 185);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 24:00');
  await page.mouse.move(x, bounds.y + bounds.height + 160);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 23:30');
  await expect.poll(() => panel.locator('.day-drop-marker').evaluate(
    (element) => new Promise((resolve) => setTimeout(() => resolve(element.textContent), 500))
  )).toBe('Duration 23:30');
  await page.mouse.move(x, bounds.y + bounds.height + 185);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 24:00');
  await page.mouse.move(x, bounds.y + bounds.height + 160);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 23:30');
  await page.mouse.move(x, bounds.y + bounds.height + 135);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 23:00');
  await page.mouse.up();
  await expect(block).toContainText('12:00–24:00');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(block).toContainText('00:00–11:00');
});

test('dragging past the minimum reverses immediately', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await addTask(page, 'Minimum resize', today, '12:00', '01:00');
  await openToday(page);
  const panel = drawer(page);
  const block = panel.locator('.day-timed-entry').filter({ hasText: 'Minimum resize' });
  const handle = block.getByRole('button', { name: 'Resize Minimum resize', exact: false });
  await handle.scrollIntoViewIfNeeded();
  const source = (await handle.boundingBox())!;
  const bounds = (await panel.locator('.day-drawer-body').boundingBox())!;
  const x = source.x + source.width / 2;
  await page.mouse.move(x, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, bounds.y - 200);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 00:15');
  await page.mouse.move(x, bounds.y - 175);
  await expect(panel.locator('.day-drop-marker')).toHaveText('Duration 00:45');
  await expect.poll(() => panel.locator('.day-drop-marker').evaluate(
    (element) => new Promise((resolve) => setTimeout(() => resolve(element.textContent), 500))
  )).toBe('Duration 00:45');
  await page.mouse.up();
  await expect(block).toContainText('12:00–12:45');
});

test('touch resizes from the bottom edge without opening the editor', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native touch gestures use the Chromium DevTools protocol.');
  const context = await browser.newContext({ viewport: { width: 1280, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await addTask(page, 'Touch resize', today, '09:00', '01:00');
  await page.setViewportSize({ width: 390, height: 844 });
  await openToday(page);
  const block = drawer(page).locator('.day-timed-entry').filter({ hasText: 'Touch resize' });
  const handle = block.getByRole('button', { name: 'Resize Touch resize', exact: false });
  await handle.scrollIntoViewIfNeeded();
  await handle.evaluate((element) => {
    const body = element.closest('.day-drawer-body')!;
    const bounds = body.getBoundingClientRect();
    body.scrollTop += element.getBoundingClientRect().top - (bounds.top + bounds.height / 2);
  });
  const box = (await handle.boundingBox())!;
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
  await expect.poll(() => page.evaluate(({ x, y }) =>
    document.elementFromPoint(x, y)?.closest('.day-resize-handle')?.getAttribute('aria-label'), start))
    .toContain('Resize Touch resize');
  const client = await context.newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, y: start.y + 25 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(block).toContainText('09:00–10:30');
  await expect(editor(page)).toBeHidden();
  await context.close();
});
