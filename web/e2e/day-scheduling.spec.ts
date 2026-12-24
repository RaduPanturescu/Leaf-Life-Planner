import { expect, test, type Page, type Locator } from '@playwright/test';

const drawer = (page: Page) => page.getByRole('dialog', { name: 'Day details' });
const editor = (page: Page) => page.locator('#item-dialog');

async function openToday(page: Page) {
  await page.locator('.calendar-day.selected .date-number').click();
  await expect(drawer(page)).toBeVisible();
}

async function addTask(page: Page, title: string, date: string, time?: string, duration?: string) {
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  await editor(page).getByLabel('Task name').fill(title);
  await editor(page).getByLabel('Due date').fill(date);
  if (time) await editor(page).getByLabel('Start time').fill(time);
  if (duration) await editor(page).getByLabel('Duration').fill(duration);
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
}

async function dragTo(page: Page, handle: Locator, hour: number, minute: number) {
  const row = drawer(page).locator(`[data-hour="${String(hour).padStart(2, '0')}"] .day-hour-items`);
  await handle.scrollIntoViewIfNeeded();
  await row.evaluate((element, minute) => {
    const body = element.closest('.day-drawer-body')!;
    const bounds = body.getBoundingClientRect();
    const target = element.getBoundingClientRect();
    body.scrollTop += target.top + minute / 60 * target.height - (bounds.bottom - 90);
  }, minute);
  const source = (await handle.boundingBox())!;
  const target = (await row.boundingBox())!;
  const x = Math.max(target.x + 25, source.x + source.width / 2);
  const y = target.y + minute / 60 * target.height + 2;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2 + 8, source.y + source.height / 2 + 8);
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.up();
}

async function timeTextCenter(time: Locator) {
  return time.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const box = range.getBoundingClientRect();
    return box.y + box.height / 2;
  });
}

test('event titles are vertically centered with their time and drag handle', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await openToday(page);
  const panel = drawer(page);
  await panel.getByRole('button', { name: 'Add to this day' }).click();
  await editor(page).getByLabel('Event name').fill('Coffee with Anna and friends with a longer event name');
  await editor(page).getByLabel('Time', { exact: true }).fill('12:00');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();

  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    for (const name of ['Coffee with Anna', 'Coffee with Anna and friends with a longer event name']) {
      const event = panel.locator('.day-timed-entry.event').filter({ hasText: name }).first();
      const card = (await event.boundingBox())!;
      const title = (await event.locator('strong').boundingBox())!;
      const handle = (await event.locator('.day-drag-handle').boundingBox())!;
      const center = (box: { y: number; height: number }) => box.y + box.height / 2;
      expect(Math.abs(center(title) - center(card))).toBeLessThan(2);
      expect(Math.abs(center(title) - await timeTextCenter(event.locator('time')))).toBeLessThan(2);
      expect(Math.abs(center(title) - center(handle))).toBeLessThan(2);
    }
  }
  await panel.getByText('Coffee with Anna', { exact: true }).click();
  await expect(editor(page)).toBeVisible();
});

test('task times are vertically centered with the title and controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await addTask(page, 'Short task', today, '09:00', '00:15');
  await addTask(page, 'Long task', today, '12:00', '02:00');
  await openToday(page);
  const panel = drawer(page);
  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    for (const name of ['Short task', 'Long task']) {
      const task = panel.locator('.day-timed-entry.todo').filter({ hasText: name });
      const title = (await task.locator('strong').boundingBox())!;
      const handle = (await task.locator('.day-drag-handle').boundingBox())!;
      const checkbox = (await task.getByRole('button', { name: `Mark complete ${name}` }).boundingBox())!;
      const center = (box: { y: number; height: number }) => box.y + box.height / 2;
      const time = await timeTextCenter(task.locator('time'));
      expect(Math.abs(time - center(title))).toBeLessThan(2);
      expect(Math.abs(time - center(handle))).toBeLessThan(2);
      expect(Math.abs(time - center(checkbox))).toBeLessThan(2);
    }
  }
});

test('duration accepts HH:MM and preserves individual minutes across midnight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  const name = 'Precise duration ' + Date.now();
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('button', { name: 'Add to-do' }).click();
  const form = editor(page);
  const duration = form.getByLabel('Duration');
  await expect(duration).toBeDisabled();
  await expect(duration).toHaveAttribute('placeholder', '--:--');
  await expect(duration.locator('..')).not.toContainText('(HH:MM)');
  await form.getByLabel('Task name').fill(name);
  await form.getByLabel('Due date').fill(today);
  await form.getByLabel('Start time').fill('23:50');
  await expect(duration).toHaveAttribute('inputmode', 'numeric');
  await expect(duration).toHaveValue('01:00');
  for (const invalid of ['00:00', '00:14', '00:60', '24:01']) {
    await duration.fill(invalid);
    expect(await duration.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(false);
  }
  await form.getByRole('button', { name: 'Save Item' }).click();
  await expect(form.getByRole('alert')).toContainText('00:15 to 24:00');
  await expect(form).toBeVisible();
  await duration.fill('24:00');
  expect(await duration.evaluate((element: HTMLInputElement) => element.checkValidity())).toBe(true);
  await duration.fill('');
  await duration.pressSequentially('0017');
  await expect(duration).toHaveValue('00:17');
  await duration.press('ArrowLeft');
  await duration.press('Backspace');
  await duration.pressSequentially('1');
  await expect(duration).toHaveValue('00:17');
  await form.getByRole('button', { name: 'Save Item' }).click();
  await expect(form).toBeHidden();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  const panel = drawer(page);
  await expect(panel.locator('.day-timed-entry').filter({ hasText: name })).toContainText('23:50–24:00');
  await panel.getByRole('button', { name: 'Next day' }).click();
  const continued = panel.locator('.day-timed-entry').filter({ hasText: name });
  await expect(continued).toContainText('00:00–00:07');
  await continued.getByRole('button', { name: `View ${name}` }).click();
  await expect(form.locator('.showcase-facts')).toContainText('17 minutes');
  await form.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(duration).toHaveValue('00:17');
});

test('drag handles cannot be text-selected and remain keyboard accessible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await openToday(page);
  const panel = drawer(page);
  for (const name of ['Plan the week', 'Coffee with Anna']) {
    const handle = panel.getByRole('button', { name: `Move ${name}; drag to a time or use arrow keys` });
    await expect(handle).toHaveCSS('user-select', 'none');
    await handle.dblclick();
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');
    await handle.focus();
    await expect(handle).toBeFocused();
  }
});

test('task durations retain accessible controls and continue across midnight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await addTask(page, 'Timed task', today, '09:00', '00:15');
  await openToday(page);
  const panel = drawer(page);
  const block = panel.locator('.day-timed-entry').filter({ hasText: 'Timed task' });
  await expect(block).toContainText('09:00–09:15');
  expect((await block.boundingBox())!.height).toBe(44);
  await block.getByRole('button', { name: 'View Timed task' }).click();
  await expect(editor(page).locator('.showcase-facts')).toContainText('15 minutes');
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Start time').fill('23:30');
  await editor(page).getByLabel('Duration').fill('02:00');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await expect(block).toContainText('23:30–24:00');
  expect((await block.boundingBox())!.height).toBe(44);
  await panel.getByRole('button', { name: 'Next day' }).click();
  await expect(block).toContainText('00:00–01:30');
  expect((await block.boundingBox())!.height).toBe(75);
  const continuationHandle = block.getByRole('button', { name: /Move Timed task/ });
  await continuationHandle.focus();
  await page.keyboard.press('ArrowDown');
  await expect(block).toContainText('00:00–01:45');
  await expect(continuationHandle).toBeFocused();
  await block.getByRole('button', { name: 'Mark complete Timed task' }).click();
  await expect(block.getByRole('button', { name: 'Mark incomplete Timed task' })).toBeVisible();
  await panel.getByRole('button', { name: 'Previous day' }).click();
  await expect(block).toContainText('23:45–24:00');
  await expect(block.getByRole('button', { name: 'Mark incomplete Timed task' })).toBeVisible();
  await block.getByRole('button', { name: 'View Timed task' }).click();
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Start time').fill('');
  await expect(editor(page).getByLabel('Duration')).toBeDisabled();
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await expect(panel.locator('.day-drawer-untimed').getByText('Timed task', { exact: true })).toBeVisible();
});

test('events and tasks can be rescheduled and retain their times after reload', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  const suffix = Date.now();
  const task = 'Drag task ' + suffix;
  const event = 'Drag event ' + suffix;
  await addTask(page, task, today);
  await openToday(page);
  const panel = drawer(page);
  await panel.getByRole('button', { name: 'Add to this day' }).click();
  await editor(page).getByLabel('Event name').fill(event);
  await editor(page).getByLabel('Time', { exact: true }).fill('09:00');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();

  const taskHandle = panel.getByRole('button', { name: `Move ${task}; drag to a time or use arrow keys` });
  await taskHandle.focus();
  await page.keyboard.press('ArrowDown');
  const taskBlock = panel.locator('.day-timed-entry').filter({ hasText: task });
  await expect(taskBlock).toContainText('09:15–10:15');
  const eventBlock = panel.locator('.day-timed-entry').filter({ hasText: event });
  await dragTo(page, eventBlock.getByRole('button', { name: `Move ${event}; drag to a time or use arrow keys` }), 10, 0);
  await expect(eventBlock).toContainText('10:00');
  await dragTo(page, taskBlock.getByRole('button', { name: `Move ${task}; drag to a time or use arrow keys` }), 10, 30);
  await expect(taskBlock).toContainText('10:30–11:30');
  await taskHandle.focus();
  await page.keyboard.press('Shift+ArrowUp');
  await expect(taskBlock).toContainText('09:30–10:30');
  await expect(taskHandle).toBeFocused();
  await page.keyboard.press('Shift+ArrowDown');
  await expect(taskBlock).toContainText('10:30–11:30');
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  await expect(panel.locator('.day-timed-entry').filter({ hasText: event })).toContainText('10:00');
  await expect(panel.locator('.day-timed-entry').filter({ hasText: task })).toContainText('10:30–11:30');
  await panel.getByRole('button', { name: `View ${task}` }).click();
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Start time').fill('23:45');
  await editor(page).getByLabel('Duration').fill('00:30');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await expect(page.locator('.sync-status')).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await openToday(page);
  await expect(panel.locator('.day-timed-entry').filter({ hasText: task })).toContainText('23:45–24:00');
  await panel.getByRole('button', { name: 'Next day' }).click();
  const continuation = panel.locator('.day-timed-entry').filter({ hasText: task });
  await expect(continuation).toContainText('00:00–00:15');
  page.once('dialog', (dialog) => dialog.accept());
  await panel.getByRole('button', { name: /Hold to clear day/ }).dispatchEvent('click', { detail: 0 });
  await expect(continuation.getByRole('button', { name: `Mark incomplete ${task}` })).toBeVisible();
});

test('overlapping tasks have separate columns', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await addTask(page, 'Short overlap', today, '09:00', '00:15');
  await addTask(page, 'Long overlap', today, '09:00', '02:00');
  await addTask(page, 'Adjacent task', today, '09:45', '00:15');
  await openToday(page);
  const short = (await drawer(page).locator('.day-timed-entry').filter({ hasText: 'Short overlap' }).boundingBox())!;
  const long = (await drawer(page).locator('.day-timed-entry').filter({ hasText: 'Long overlap' }).boundingBox())!;
  const adjacent = (await drawer(page).locator('.day-timed-entry').filter({ hasText: 'Adjacent task' }).boundingBox())!;
  expect(short.y).toBe(long.y);
  expect(short.height).toBe(44);
  expect(long.height).toBe(100);
  expect(short.x >= long.x + long.width || long.x >= short.x + short.width).toBe(true);
  expect(short.x >= adjacent.x + adjacent.width || adjacent.x >= short.x + short.width).toBe(true);
  for (const title of ['Short overlap', 'Adjacent task']) {
    await drawer(page).getByRole('button', { name: `View ${title}` }).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).getByRole('button', { name: 'Close details' }).click();
  }
});

test('dragging near the bottom scrolls the day to later hours', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await openToday(page);
  const panel = drawer(page);
  const body = panel.locator('.day-drawer-body');
  const event = panel.locator('.day-timed-entry').filter({ hasText: 'Coffee with Anna' });
  const handle = event.getByRole('button', { name: /Move Coffee with Anna/ });
  await handle.scrollIntoViewIfNeeded();
  const before = await body.evaluate((element) => element.scrollTop);
  const source = (await handle.boundingBox())!;
  const viewport = (await body.boundingBox())!;
  const x = source.x + source.width / 2;
  await page.mouse.move(x, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(x + 8, viewport.y + viewport.height - 15);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(before + 100);
  await page.mouse.up();
  await expect(event.locator('time')).not.toHaveText('10:00');
});

test('the mobile drag handle supports touch without opening the editor', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native touch gestures use the Chromium DevTools protocol.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await openToday(page);
  const panel = drawer(page);
  const client = await context.newCDPSession(page);
  const taskHandle = panel.getByRole('button', { name: /Move Plan the week/ });
  const one = panel.locator('[data-hour="01"] .day-hour-items');
  const untimed = (await taskHandle.boundingBox())!;
  const oneTarget = (await one.boundingBox())!;
  const untimedStart = { x: untimed.x + untimed.width / 2, y: untimed.y + untimed.height / 2, id: 3 };
  const untimedEnd = { x: oneTarget.x + 30, y: oneTarget.y + 2, id: 3 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [untimedStart] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...untimedStart, y: untimedStart.y + 12 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [untimedEnd] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const task = panel.locator('.day-timed-entry').filter({ hasText: 'Plan the week' });
  await expect(task).toContainText('01:00–02:00');
  const event = panel.locator('.day-timed-entry').filter({ hasText: 'Coffee with Anna' });
  const handle = event.getByRole('button', { name: /Move Coffee with Anna/ });
  await handle.scrollIntoViewIfNeeded();
  const row = panel.locator('[data-hour="11"] .day-hour-items');
  await row.evaluate((element) => {
    const body = element.closest('.day-drawer-body')!;
    const bounds = body.getBoundingClientRect();
    const target = element.getBoundingClientRect();
    body.scrollTop += target.top + target.height / 4 - (bounds.bottom - 90);
  });
  const source = (await handle.boundingBox())!;
  const target = (await row.boundingBox())!;
  const start = { x: source.x + source.width / 2, y: source.y + source.height / 2, id: 1 };
  const end = { x: start.x, y: target.y + target.height / 4 + 2, id: 1 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, y: start.y + 12 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(event).toContainText('11:15');
  await expect(editor(page)).toBeHidden();
  await taskHandle.scrollIntoViewIfNeeded();
  const firstHour = panel.locator('[data-hour="01"] .day-hour-items');
  const taskSource = (await taskHandle.boundingBox())!;
  const taskTarget = (await firstHour.boundingBox())!;
  const taskStart = { x: taskSource.x + taskSource.width / 2, y: taskSource.y + taskSource.height / 2, id: 2 };
  const taskEnd = { x: taskStart.x, y: taskTarget.y + taskTarget.height / 2 + 2, id: 2 };
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [taskStart] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...taskStart, y: taskStart.y + 12 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [taskEnd] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(task).toContainText('01:30–02:30');
  await expect(editor(page)).toBeHidden();
  await context.close();
});
