import { expect, test, type Page } from '@playwright/test';

const drawer = (page: Page) => page.getByRole('dialog', { name: 'Day details' });
const editor = (page: Page) => page.locator('#item-dialog');

function longDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric'
  });
}

function offsetDate(value: string, offset: number) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day + offset);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

async function openDay(page: Page, date: string) {
  await page.locator(`.calendar-day[data-day="${date}"] .date-number`).click();
  await expect(drawer(page)).toBeVisible();
}

async function emptyDay(page: Page) {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Next month' }).click();
  const cell = page.locator('.calendar-day:not(.outside)[data-day$="-25"]');
  const date = (await cell.getAttribute('data-day'))!;
  await openDay(page, date);
  return date;
}

async function ensureDayOpen(page: Page, date: string) {
  if (!(await drawer(page).isVisible())) await openDay(page, date);
}

async function addEvent(page: Page, date: string, title: string, time?: string) {
  await ensureDayOpen(page, date);
  await drawer(page).getByRole('button', { name: 'Add to this day' }).click();
  await expect(editor(page)).toBeVisible();
  await expect(editor(page).getByLabel('Date', { exact: true })).toHaveValue(date);
  await editor(page).getByLabel('Event name').fill(title);
  if (time) await editor(page).getByLabel('Time', { exact: true }).fill(time);
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await ensureDayOpen(page, date);
  await expect(drawer(page).getByText(title, { exact: true })).toBeVisible();
}

test('current time marker follows local time and appears only on today', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 2, 10, 10, 14, 0) });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await openDay(page, '2026-03-10');
  const marker = drawer(page).locator('.day-current-time');
  const label = marker.locator('.day-current-time-label');
  const line = marker.locator('.day-current-time-line');
  const hour = (value: string) => drawer(page).locator(`[data-hour="${value}"] .day-hour-label`);
  const timeline = drawer(page).locator('.day-timeline');
  await expect(marker).toHaveAttribute('aria-label', 'Current time 10:14');
  await expect(label).toHaveCSS('background-color', 'rgb(65, 105, 225)');
  await expect(label).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(line).toHaveCSS('border-top-style', 'dashed');
  await expect(hour('10')).toBeHidden();
  await expect(hour('09')).toBeVisible();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const timeLabel = (await label.boundingBox())!;
    const hourLabel = (await hour('09').boundingBox())!;
    const guide = (await line.boundingBox())!;
    const grid = (await timeline.boundingBox())!;
    expect(Math.abs(timeLabel.x - hourLabel.x)).toBeLessThan(1);
    expect(Math.abs(guide.x - grid.x - 52)).toBeLessThan(1);
    expect(Math.abs(guide.x + guide.width - grid.x - grid.width)).toBeLessThan(1);
  }
  await page.clock.fastForward('01:00');
  await expect(marker).toHaveAttribute('aria-label', 'Current time 10:15');
  await page.clock.fastForward('15:00');
  await expect(marker).toHaveAttribute('aria-label', 'Current time 10:30');
  await expect(hour('10')).toBeHidden();
  await page.clock.fastForward('03:00');
  await expect(marker).toHaveAttribute('aria-label', 'Current time 10:33');
  await expect(hour('10')).toBeVisible();
  await page.clock.fastForward('26:00');
  await expect(marker).toHaveAttribute('aria-label', 'Current time 10:59');
  await expect(hour('11')).toBeHidden();
  await drawer(page).getByRole('button', { name: 'Next day' }).click();
  await expect(marker).toHaveCount(0);
  await expect(hour('11')).toBeVisible();
  await drawer(page).getByRole('button', { name: 'Previous day' }).click();
  await expect(marker).toHaveAttribute('aria-label', 'Current time 10:59');
  await page.clock.setSystemTime(new Date(2026, 2, 11, 0, 0, 0));
  await page.clock.fastForward('01:00');
  await expect(marker).toHaveCount(0);
  await drawer(page).getByRole('button', { name: 'Next day' }).click();
  await expect(marker).toHaveAttribute('aria-label', 'Current time 00:01');
});

test('events are ordered, editable and have no completion controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const date = await emptyDay(page);
  const panel = drawer(page);
  const body = panel.locator('.day-drawer-body');
  await expect(panel.getByRole('heading', { name: longDate(date) })).toBeVisible();
  await expect(body.locator('[data-hour]')).toHaveCount(24);
  for (let hour = 0; hour < 24; hour++) {
    await expect(body.locator('[data-hour]').nth(hour)).toHaveAttribute('data-hour', String(hour).padStart(2, '0'));
    await expect(body.locator('[data-hour]').nth(hour)).toHaveCSS('height', '50px');
  }
  await expect(body.locator('.day-entry')).toHaveCount(0);
  await expect(body.getByRole('heading', { name: 'Any time' })).toHaveCount(0);
  await expect(body.getByText('No untimed items.')).toHaveCount(0);
  await expect(body.getByText('Drag the handles', { exact: false })).toHaveCount(0);

  await addEvent(page, date, 'Late appointment', '09:45');
  await expect(body.getByRole('heading', { name: 'Any time' })).toHaveCount(0);
  await addEvent(page, date, 'Anytime appointment');
  await addEvent(page, date, 'Early appointment', '09:05');
  await addEvent(page, date, 'Evening appointment', '18:30');
  const nine = body.locator('[data-hour="09"]');
  await expect(nine.locator('.day-timed-entry').filter({ hasText: 'Early appointment' })).toContainText('09:05');
  await expect(nine.locator('.day-timed-entry').filter({ hasText: 'Late appointment' })).toContainText('09:45');
  await expect(body.locator('[data-hour="18"] .day-timed-entry').filter({ hasText: 'Evening appointment' })).toContainText('18:30');
  const early = nine.getByText('Early appointment', { exact: true });
  const late = nine.getByText('Late appointment', { exact: true });
  await expect(early).toBeVisible();
  await expect(late).toBeVisible();
  const titles = await nine.locator('.item-content strong').allTextContents();
  expect(titles.indexOf('Early appointment')).toBeLessThan(titles.indexOf('Late appointment'));
  await expect(body.getByRole('heading', { name: 'Any time' })).toBeVisible();
  await expect(body.getByText('Anytime appointment', { exact: true })).toBeVisible();
  await expect(body.locator('[data-hour]').getByText('Anytime appointment', { exact: true })).toHaveCount(0);
  await expect(body.getByRole('button', { name: 'Move Anytime appointment; drag to a time or use arrow keys' }))
    .toHaveAccessibleDescription(/15-minute steps/);
  const eventFilter = panel.getByRole('group', { name: 'Day filters' }).getByRole('button', { name: 'Events', exact: true });
  await eventFilter.click();
  await expect(body.getByRole('heading', { name: 'Any time' })).toHaveCount(0);
  await expect(body.locator('[data-hour]')).toHaveCount(24);
  await eventFilter.click();
  await expect(body.getByRole('heading', { name: 'Any time' })).toBeVisible();

  await early.click();
  await expect(editor(page)).toBeVisible();
  await expect(editor(page).getByText('Status', { exact: true })).toHaveCount(0);
  await expect(editor(page).getByRole('button', { name: /Mark (in)?complete/ })).toHaveCount(0);
  const actions = editor(page).locator('.showcase-actions');
  await expect(actions.locator('button')).toHaveCount(2);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 720 });
    const edit = (await actions.getByRole('button', { name: 'Edit', exact: true }).boundingBox())!;
    const remove = (await actions.getByRole('button', { name: /Hold to delete/ }).boundingBox())!;
    expect(edit.x + edit.width).toBeLessThanOrEqual(remove.x);
    expect(Math.abs(edit.y - remove.y)).toBeLessThan(2);
  }
  await editor(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await editor(page).getByLabel('Event name').fill('Edited appointment');
  await editor(page).getByLabel('Time', { exact: true }).fill('11:15');
  await editor(page).getByRole('button', { name: 'Save Item' }).click();
  await expect(editor(page)).toBeHidden();
  await ensureDayOpen(page, date);
  await expect(nine.getByText('Early appointment', { exact: true })).toHaveCount(0);
  const eleven = body.locator('[data-hour="11"]');
  await expect(eleven).toContainText('Edited appointment');
  await expect(eleven).toContainText('11:15');
  await expect(eleven.getByRole('button', { name: /Mark (in)?complete Edited appointment/ })).toHaveCount(0);
  await expect(eleven.locator('.item-done')).toHaveCount(0);
});

test('overview shows task priorities but never event priority', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const side = page.locator('.day-card');
  const event = side.locator('.day-entry').filter({ hasText: 'Coffee with Anna' });
  const task = side.locator('.day-entry').filter({ hasText: 'Plan the week' });
  const eventChip = page.locator('.calendar-entry.event').filter({ hasText: 'Coffee with Anna' });
  await eventChip.locator('..').locator('.date-number').click();
  await drawer(page).getByRole('button', { name: 'Close day details' }).click();

  await expect(event).toBeVisible();
  await expect(event.locator('.priority')).toHaveCount(0);
  await expect(eventChip.locator('.priority-mark')).toHaveCount(0);
  await expect(eventChip).not.toHaveClass(/priority-(low|medium|high)|imminent/);
  await expect(eventChip).toHaveAttribute('title', 'Coffee with Anna');
  await expect(eventChip).toHaveAccessibleName('Coffee with Anna');
  await event.getByText('Coffee with Anna').click();
  const editor = page.locator('#item-dialog');
  await expect(editor.locator('.showcase-fact').filter({ hasText: 'Priority' })).toHaveCount(0);
  await editor.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editor.getByLabel('Priority')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Save Item' }).click();
  await expect(editor).toBeHidden();

  for (const priority of ['medium', 'low', 'high']) {
    if (priority !== 'medium') {
      await task.getByRole('button', { name: 'View Plan the week' }).click();
      await editor.getByRole('button', { name: 'Edit', exact: true }).click();
      await editor.getByLabel('Priority').selectOption(priority);
      await editor.getByRole('button', { name: 'Save Item' }).click();
      await expect(editor).toBeHidden();
    }
    const indicator = task.locator('.priority');
    await expect(indicator).toHaveText(`${priority} priority`);
    await expect(indicator).toHaveClass(new RegExp(`\\b${priority}\\b`));
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const theme of ['light', 'dark']) {
        await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
        const labelBox = (await indicator.boundingBox())!;
        const contentBox = (await task.locator('.item-content').boundingBox())!;
        const rowBox = (await task.boundingBox())!;
        expect(contentBox.y + contentBox.height).toBeLessThanOrEqual(labelBox.y);
        expect(labelBox.x + labelBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
        expect(await task.locator('strong').evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getClientRects().length;
        })).toBe(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    }
    await page.setViewportSize({ width: 1280, height: 844 });
  }

  const taskId = await task.getAttribute('data-todo-id');
  await task.getByRole('button', { name: 'View Plan the week' }).click();
  await editor.getByRole('button', { name: 'Edit', exact: true }).click();
  const longTitle = 'A long task title that must wrap naturally when there is not enough room';
  await editor.getByLabel('Task name').fill(longTitle);
  await editor.getByRole('button', { name: 'Save Item' }).click();
  await expect(editor).toBeHidden();
  const longTask = side.locator(`[data-todo-id="${taskId}"]`);
  const lineCount = await longTask.locator('strong').evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  });
  expect(lineCount).toBeGreaterThan(1);
  await expect(longTask.locator('.priority')).toHaveText('high priority');
  await longTask.getByRole('button', { name: `Mark complete ${longTitle}` }).click();
  await expect(longTask.getByRole('button', { name: `Mark incomplete ${longTitle}` })).toBeVisible();
});

test('item details show capitalized priority with the matching exclamation icons', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await openDay(page, today);
  const task = () => drawer(page).getByRole('button', { name: 'View Plan the week' });
  for (const [priority, label, icons] of [
    ['medium', 'Medium', '❗'],
    ['low', 'Low', ''],
    ['high', 'High', '❗❗']
  ]) {
    await ensureDayOpen(page, today);
    await task().click();
    const details = page.locator('#item-dialog');
    if (priority !== 'medium') {
      await details.getByRole('button', { name: 'Edit', exact: true }).click();
      await details.getByLabel('Priority').selectOption(priority);
      await details.getByRole('button', { name: 'Save Item' }).click();
      await expect(details).toBeHidden();
      await ensureDayOpen(page, today);
      await task().click();
    }
    const fact = details.locator('.showcase-fact').filter({ hasText: 'Priority' });
    await expect(fact.locator('dd')).toHaveText(icons ? `${label} ${icons}` : label);
    await expect(fact.locator('[aria-hidden="true"]')).toHaveCount(icons ? 1 : 0);
    await details.getByRole('button', { name: 'Close details' }).click();
  }
});

test('day navigation crosses month boundaries and closing restores focus', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const cell = page.locator('.calendar-day:not(.outside)').last();
  const date = (await cell.getAttribute('data-day'))!;
  const next = offsetDate(date, 1);
  const trigger = cell.locator('.date-number');
  await trigger.click();
  await expect(drawer(page).getByRole('heading', { name: longDate(date) })).toBeVisible();
  await expect.poll(() => drawer(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await drawer(page).getByRole('button', { name: 'Next day' }).click();
  await expect(drawer(page).getByRole('heading', { name: longDate(next) })).toBeVisible();
  await drawer(page).getByRole('button', { name: 'Previous day' }).click();
  await expect(drawer(page).getByRole('heading', { name: longDate(date) })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await drawer(page).getByRole('button', { name: 'Close day details' }).click();
  await expect(drawer(page)).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('day drawer slides out from the close button, Escape and backdrop', async ({ page }) => {
  const date = await emptyDay(page);
  const panel = drawer(page);
  await page.addStyleTag({ content: '.day-drawer.is-closing { animation-play-state: paused !important; }' });
  for (const action of ['button', 'escape', 'backdrop']) {
    await panel.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    if (action === 'button') await panel.getByRole('button', { name: 'Close day details' }).click();
    else if (action === 'escape') await page.keyboard.press('Escape');
    else await page.mouse.click(10, 300);
    await expect(panel).toHaveClass(/is-closing/);
    const positions = await panel.evaluate((element) => {
      const animation = element.getAnimations().find((item) => item instanceof CSSAnimation && item.animationName === 'day-drawer-exit')!;
      animation.currentTime = 50;
      const start = new DOMMatrix(getComputedStyle(element).transform).m41;
      animation.currentTime = 220;
      const end = new DOMMatrix(getComputedStyle(element).transform).m41;
      animation.finish();
      return { start, end };
    });
    expect(positions.end).toBeGreaterThan(positions.start);
    await expect(panel).toBeHidden();
    if (action !== 'backdrop') await openDay(page, date);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDay(page, date);
  await panel.getByRole('button', { name: 'Close day details' }).click();
  await expect(panel).toBeHidden();
});

test('day header aligns its date and navigation and places clear day on the right', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await emptyDay(page);
  const panel = drawer(page);
  await expect(panel.getByText('DAY VIEW', { exact: true })).toHaveCount(0);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const heading = (await panel.locator('.day-drawer-heading').boundingBox())!;
    const date = (await panel.locator('h2').boundingBox())!;
    const navigation = (await panel.locator('.day-drawer-navigation').boundingBox())!;
    const add = (await panel.getByRole('button', { name: 'Add to this day' }).boundingBox())!;
    const clear = (await panel.getByRole('button', { name: /Hold to clear day/ }).boundingBox())!;
    expect(date.x + date.width).toBeLessThanOrEqual(navigation.x);
    expect(Math.abs(date.y + date.height / 2 - navigation.y - navigation.height / 2)).toBeLessThan(2);
    expect(navigation.x + navigation.width).toBeLessThanOrEqual(heading.x + heading.width);
    expect(clear.x).toBeGreaterThan(add.x);
    expect(clear.x + clear.width).toBeLessThanOrEqual(heading.x + heading.width);
  }
});

test('opening and closing the day drawer leaves the dashboard in place', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.addStyleTag({ content: '::-webkit-scrollbar { width: 15px; height: 15px; }' });
  await page.evaluate(() => { document.body.style.minHeight = '200vh'; });
  await expect(page.locator('html')).toHaveCSS('scrollbar-gutter', 'stable');
  const panel = drawer(page);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 700 });
    const trigger = page.locator('.calendar-day:not(.outside) .date-number').first();
    await trigger.scrollIntoViewIfNeeded();
    const dashboard = page.locator('.calendar-card');
    const measure = () => dashboard.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, scroll: window.scrollY };
    });
    const before = await measure();
    await trigger.click();
    await expect(panel).toBeVisible();
    const open = await measure();
    await panel.getByRole('button', { name: 'Close day details' }).click();
    await expect(panel).toBeHidden();
    const closed = await measure();
    for (const key of ['x', 'y', 'width', 'scroll'] as const) {
      expect(Math.abs(open[key] - before[key]), `${key} changed when opening at ${width}px`).toBeLessThan(0.5);
      expect(Math.abs(closed[key] - before[key]), `${key} changed when closing at ${width}px`).toBeLessThan(0.5);
    }
  }
});

test('anniversaries show a cake and date alongside the name in the day panel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await page.getByRole('button', { name: 'Add birthday' }).click();
  const birthday = page.getByRole('dialog');
  await birthday.getByLabel("Person's name").fill('Drawer birthday');
  await birthday.getByLabel('Birthday (DD/MM)').fill(today.slice(8) + '/' + today.slice(5, 7));
  await birthday.getByRole('button', { name: 'Save birthday' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await openDay(page, today);

  const panel = drawer(page);
  const entry = panel.locator('.day-entry').filter({ hasText: 'Drawer birthday' });
  const name = entry.locator('strong');
  const date = entry.locator('small');
  const cake = entry.locator('.day-check-spacer');
  const priority = entry.locator('.priority');
  const [year, month, day] = today.split('-').map(Number);
  await expect(date).toHaveText(new Date(year, month - 1, day).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric'
  }));
  await expect(cake).toHaveText('🎂');
  await expect(cake).toHaveAttribute('aria-hidden', 'true');
  await expect(entry.locator('[data-toggle]')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Mark complete Plan the week' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Mark complete Coffee with Anna' })).toHaveCount(0);

  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 700 });
    const cakeBox = (await cake.boundingBox())!;
    const nameBox = (await name.boundingBox())!;
    const dateBox = (await date.boundingBox())!;
    const priorityBox = (await priority.boundingBox())!;
    expect(cakeBox.x + cakeBox.width).toBeLessThanOrEqual(nameBox.x);
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(dateBox.x);
    for (const box of [cakeBox, nameBox, dateBox]) {
      expect(Math.abs((box.y + box.height / 2) - (priorityBox.y + priorityBox.height / 2))).toBeLessThan(1.5);
    }
  }
  await name.click();
  await expect(page.getByRole('dialog', { name: 'Drawer birthday' })).toBeVisible();
});

test('day filters independently hide and restore each category', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const today = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await page.getByRole('button', { name: 'Add birthday' }).click();
  const birthday = page.getByRole('dialog');
  await birthday.getByLabel("Person's name").fill('Drawer birthday');
  await birthday.getByLabel('Birthday (DD/MM)').fill(today.slice(8) + '/' + today.slice(5, 7));
  await birthday.getByRole('button', { name: 'Save birthday' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await openDay(page, today);
  const panel = drawer(page);
  const filters = panel.getByRole('group', { name: 'Day filters' });
  async function checkFilter(name: string, title: string, unaffected?: string) {
    const filter = filters.getByRole('button', { name, exact: true });
    const item = panel.getByText(title, { exact: true });
    await expect(item).toBeVisible();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await filter.click();
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    await expect(item).toBeHidden();
    if (unaffected) await expect(panel.getByText(unaffected, { exact: true })).toBeVisible();
    await filter.click();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await expect(item).toBeVisible();
  }
  await checkFilter('Events', 'Coffee with Anna', 'Plan the week');
  await checkFilter('Tasks and shopping', 'Plan the week', 'Coffee with Anna');
  await checkFilter('Anniversaries', 'Drawer birthday');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await panel.getByRole('button', { name: 'Next day' }).click();
  await checkFilter('Life admin', 'Renew passport');
  await panel.getByRole('button', { name: 'Next day' }).click();
  await checkFilter('Tasks and shopping', 'Pick up groceries');
});

test('holding clear day completes tasks but not events or items on another day', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const date = (await page.locator('.calendar-day.selected').getAttribute('data-day'))!;
  const next = offsetDate(date, 1);
  await openDay(page, date);
  await expect(drawer(page).getByRole('button', { name: 'Mark complete Plan the week' })).toBeVisible();
  await expect(drawer(page).getByText('Coffee with Anna', { exact: true })).toBeVisible();
  await drawer(page).getByRole('button', { name: 'Next day' }).click();
  await addEvent(page, next, 'Keep next event', '08:00');
  await drawer(page).getByRole('button', { name: 'Previous day' }).click();
  const clear = drawer(page).getByRole('button', { name: /hold to clear day/i });
  const box = (await clear.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(drawer(page).getByRole('button', { name: 'Mark incomplete Plan the week' })).toBeVisible({ timeout: 5000 });
  await page.mouse.up();
  await expect(drawer(page).getByText('Coffee with Anna', { exact: true })).toBeVisible();
  await expect(drawer(page).getByRole('button', { name: /Mark (in)?complete Coffee with Anna/ })).toHaveCount(0);
  await drawer(page).getByRole('button', { name: 'Next day' }).click();
  await expect(drawer(page).getByText('Keep next event', { exact: true })).toBeVisible();
});

test('mobile drawer fits the viewport and keeps its header visible while the hours scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const date = await emptyDay(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const panel = drawer(page);
  const body = panel.locator('.day-drawer-body');
  const title = panel.getByRole('heading', { name: longDate(date) });
  const close = panel.getByRole('button', { name: 'Close day details' });
  await expect(panel).toBeInViewport({ ratio: 1 });
  await expect(title).toBeVisible();
  const before = (await title.boundingBox())!;
  const closeBefore = (await close.boundingBox())!;
  const dimensions = await body.evaluate((element) => ({
    height: element.clientHeight, scrollHeight: element.scrollHeight,
    width: element.clientWidth, scrollWidth: element.scrollWidth
  }));
  expect(dimensions.scrollHeight).toBeGreaterThan(dimensions.height);
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
  const firstHour = (await body.locator('[data-hour="00"]').boundingBox())!;
  const secondHour = (await body.locator('[data-hour="01"]').boundingBox())!;
  expect(secondHour.y - firstHour.y).toBe(50);
  await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(body.locator('[data-hour="23"]')).toBeInViewport();
  await expect(title).toBeInViewport();
  await expect(close).toBeInViewport();
  const after = (await title.boundingBox())!;
  const closeAfter = (await close.boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  expect(Math.abs(closeAfter.y - closeBefore.y)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await close.click();
  await expect(panel).toBeHidden();
});
