import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test('birthdays are ordered through the year with a marker for the next one', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await page.setViewportSize({ width: 1280, height: 812 });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  const editor = page.getByRole('dialog');
  for (const [name, month, day] of [
    ['A very long winter birthday name', '12', '20'],
    ['Today', '06', '15'],
    ['January', '01', '01'],
    ['Summer', '07', '01'],
    ['Yesterday', '06', '14']
  ]) {
    await page.getByRole('button', { name: 'Add birthday' }).click();
    await editor.getByLabel("Person's name").fill(name);
    await editor.getByLabel('Birthday (DD/MM)').fill(day + '/' + month);
    await editor.getByRole('button', { name: 'Save birthday' }).click();
  }
  const entries = page.locator('.birthday-grid > .birthday-person');
  const link = page.locator('.birthday-link');
  const checkLink = async (from: string, to: string) => {
    await expect.poll(() => link.locator('path').evaluateAll((elements, names) => {
      const grid = elements[0].closest('.birthday-grid')!;
      const buttons = [...grid.querySelectorAll<HTMLButtonElement>('.birthday-person')];
      const avatar = (name: string) => {
        const button = buttons.find((item) => item.querySelector('strong')?.textContent === name)!;
        const face = button.querySelector<HTMLElement>('.birthday-avatar')!;
        return { x: button.offsetLeft + face.offsetLeft, y: button.offsetTop + face.offsetTop, w: face.offsetWidth, h: face.offsetHeight };
      };
      const a = avatar(names[0]), b = avatar(names[1]);
      const wraps = grid.querySelector('.birthday-link')!.getAttribute('data-layout') === 'year-wrap';
      return Math.max(...elements.map((element) => {
        const path = element as SVGPathElement;
        const start = path.getPointAtLength(0), end = path.getPointAtLength(path.getTotalLength());
        return Math.max(Math.abs(start.x - a.x - (wraps ? a.w / 2 : a.w)),
          Math.abs(start.y - a.y - (wraps ? a.h : a.h / 2)),
          Math.abs(end.x - b.x), Math.abs(end.y - b.y - b.h / 2));
      }));
    }, [from, to])).toBeLessThan(2);
  };
  const checkSmoothWrap = async () => {
    await expect(link).toHaveCSS('overflow', 'visible');
    const maxTurn = await link.locator('path').evaluateAll((elements) => {
      const svg = (elements[0] as SVGPathElement).ownerSVGElement!;
      svg.pauseAnimations();
      svg.setCurrentTime(0);
      let largest = 0;
      for (const element of elements) {
        const path = element as SVGPathElement;
        const length = path.getTotalLength();
        let previous = path.getPointAtLength(0), current = path.getPointAtLength(1);
        for (let distance = 2; distance < length; distance++) {
          const next = path.getPointAtLength(distance);
          const ax = current.x - previous.x, ay = current.y - previous.y;
          const bx = next.x - current.x, by = next.y - current.y;
          largest = Math.max(largest, Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)));
          previous = current;
          current = next;
        }
      }
      svg.unpauseAnimations();
      return largest;
    });
    expect(maxTurn).toBeLessThan(0.6);
  };
  const checkShortYearWrap = async (sourceName: string) => {
    const result = await link.locator('path').evaluateAll((elements, name) => {
      const grid = elements[0].closest('.birthday-grid')!;
      const source = [...grid.querySelectorAll<HTMLButtonElement>('.birthday-person')]
        .find((button) => button.querySelector('strong')?.textContent === name)!;
      const gridRect = grid.getBoundingClientRect();
      const avatar = source.querySelector<HTMLElement>('.birthday-avatar')!;
      const right = source.offsetLeft + avatar.offsetLeft + avatar.offsetWidth / 2;
      const labels = [...source.querySelectorAll<HTMLElement>('strong, .birthday-date')].map((label) => {
        const rect = label.getBoundingClientRect();
        return { left: rect.left - gridRect.left - 8, right: rect.right - gridRect.left + 8,
          top: rect.top - gridRect.top - 8, bottom: rect.bottom - gridRect.top + 8 };
      });
      let maxX = -Infinity, overlapsLabel = false;
      for (const element of elements) {
        const path = element as SVGPathElement;
        for (let distance = 0; distance <= path.getTotalLength(); distance += 2) {
          const point = path.getPointAtLength(distance);
          maxX = Math.max(maxX, point.x);
          overlapsLabel ||= labels.some((label) => point.x >= label.left && point.x <= label.right &&
            point.y >= label.top && point.y <= label.bottom);
        }
      }
      return { detour: maxX - right, overlapsLabel };
    }, sourceName);
    expect(result.detour).toBeLessThan(1);
    expect(result.overlapsLabel).toBe(false);
  };
  await expect(entries).toHaveCount(5);
  await expect(entries.nth(0)).toContainText('January');
  await expect(entries.nth(1)).toContainText('Yesterday');
  await expect(entries.nth(2)).toContainText('Today');
  await expect(entries.nth(2)).toHaveAttribute('data-next-birthday', 'true');
  await expect(page.locator('.birthday-next-label')).toHaveCount(0);
  await expect(link).toHaveAttribute('data-layout', 'same-row');
  await expect(link.locator('path').first()).not.toHaveAttribute('d', '');
  const threads = link.locator('.birthday-link-thread');
  await expect(threads).toHaveCount(6);
  expect(await threads.nth(0).getAttribute('d')).not.toBe(await threads.nth(1).getAttribute('d'));
  await expect(link.locator('animate[attributeName="d"]')).toHaveCount(8);
  expect(await threads.nth(0).evaluate((element) => {
    const path = element as SVGPathElement;
    const svg = path.ownerSVGElement!;
    svg.pauseAnimations();
    svg.setCurrentTime(0);
    const first = path.getPointAtLength(path.getTotalLength() / 2).y;
    svg.setCurrentTime(1);
    const second = path.getPointAtLength(path.getTotalLength() / 2).y;
    svg.unpauseAnimations();
    return Math.abs(first - second);
  })).toBeGreaterThan(0.1);
  for (const particle of await link.locator('.birthday-link-particles').all()) {
    await expect(particle).toHaveCSS('animation-direction', 'normal');
    expect(parseFloat(await particle.evaluate((element) => getComputedStyle(element).animationDuration))).toBeGreaterThanOrEqual(20);
    expect(await particle.evaluate((element) => {
      const animation = element.getAnimations()[0];
      animation.pause();
      animation.currentTime = 0;
      const start = parseFloat(getComputedStyle(element).strokeDashoffset);
      animation.currentTime = 1000;
      const end = parseFloat(getComputedStyle(element).strokeDashoffset);
      animation.play();
      return end < start;
    })).toBe(true);
  }
  await checkLink('Yesterday', 'Today');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(link).toHaveAttribute('data-layout', 'next-row');
  await checkLink('Yesterday', 'Today');
  await checkSmoothWrap();
  await page.clock.setFixedTime(new Date(2026, 11, 31, 12));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(entries.nth(0)).toContainText('January');
  await expect(entries.nth(4)).toContainText('A very long winter birthday name');
  await expect(entries.nth(0)).toHaveAttribute('data-next-birthday', 'true');
  await expect(entries.nth(0)).toHaveAccessibleName(/next year/);
  await expect(link).toHaveAttribute('data-layout', 'year-wrap');
  await checkLink('A very long winter birthday name', 'January');
  await checkSmoothWrap();
  await checkShortYearWrap('A very long winter birthday name');
  await expect(page.locator('.birthday-wrap-source')).toHaveCount(1);
  const toggle = page.getByRole('button', { name: 'Birthday link', exact: true });
  await toggle.click();
  await expect(link).toHaveCount(0);
  await expect(page.locator('.birthday-wrap-source')).toHaveCount(0);
  await toggle.click();
  await expect(link).toHaveAttribute('data-layout', 'year-wrap');
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await checkLink('A very long winter birthday name', 'January');
    await checkShortYearWrap('A very long winter birthday name');
    for (const mode of ['light', 'dark']) {
      await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, mode);
      await expect(link).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(link.locator('.birthday-link-particles').first()).toHaveCSS('animation-name', 'none');
  await expect(link.locator('animate')).toHaveCount(0);
});

test('birthday link can be turned off and remembered', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 15, 12));
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  const toggle = page.getByRole('button', { name: 'Birthday link', exact: true });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const empty = page.getByText('Add someone to remember their birthday.');
  const emptyBox = (await empty.boundingBox())!;
  expect((await toggle.boundingBox())!.y).toBeGreaterThanOrEqual(emptyBox.y + emptyBox.height);
  for (const [name, date] of [['Previous', '14/06'], ['Next', '15/06']]) {
    await page.getByRole('button', { name: 'Add birthday' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel("Person's name").fill(name);
    await dialog.getByLabel('Birthday (DD/MM)').fill(date);
    await dialog.getByRole('button', { name: 'Save birthday' }).click();
  }
  const link = page.locator('.birthday-link');
  const next = page.locator('[data-next-birthday="true"]');
  await expect(link).toBeVisible();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const gridBox = (await page.locator('.birthday-grid').boundingBox())!;
    const toggleBox = (await toggle.boundingBox())!;
    expect(toggleBox.y).toBeGreaterThanOrEqual(gridBox.y + gridBox.height);
  }
  await page.setViewportSize({ width: 1280, height: 812 });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(link).toHaveCount(0);
  await expect(next).toHaveAccessibleName(/Today: Next/);
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(link).toHaveCount(0);
  await toggle.click();
  await expect(link).toBeVisible();
  await toggle.click();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(toggle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
});

test('birthdays need only month and day and support leap day', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  await page.getByRole('navigation').getByRole('button', { name: 'Anniversaries' }).click();
  await page.getByRole('button', { name: 'Add birthday' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel("Person's name").fill('Leap birthday');
  await expect(editor.locator('input[type=date]')).toHaveCount(0);
  const birthday = editor.getByLabel('Birthday (DD/MM)');
  await expect(birthday).toHaveAttribute('inputmode', 'numeric');
  await expect(birthday).toHaveAttribute('placeholder', 'DD/MM');
  await birthday.pressSequentially('312');
  await expect(birthday).toHaveValue('31');
  await expect(editor.getByRole('alert')).toContainText('month from 01 to 12');
  await birthday.press('1');
  await expect(birthday).toHaveValue('31/1');
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await birthday.press('3');
  await expect(birthday).toHaveValue('31/1');
  await expect(editor.getByRole('alert')).toContainText('month from 01 to 12');
  await birthday.press('2');
  await expect(birthday).toHaveValue('31/12');
  await birthday.fill('31/00');
  await expect(birthday).toHaveValue('31/12');
  await expect(editor.getByRole('alert')).toContainText('month from 01 to 12');
  await birthday.fill('31/19');
  await expect(birthday).toHaveValue('31/12');
  await birthday.fill('31/20');
  await expect(birthday).toHaveValue('31/12');
  await birthday.fill('31/12');
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await birthday.evaluate((input: HTMLInputElement) => input.setSelectionRange(0, 1));
  await birthday.press('Backspace');
  await expect(birthday).toHaveValue('1/12');
  await birthday.press('3');
  await expect(birthday).toHaveValue('31/12');
  await birthday.fill('30/02');
  await editor.getByRole('button', { name: 'Save birthday' }).click();
  await expect(editor.getByRole('alert')).toContainText('valid birthday');
  await birthday.fill('');
  await birthday.pressSequentially('2902');
  await expect(birthday).toHaveValue('29/02');
  await birthday.press('Backspace');
  await expect(birthday).toHaveValue('29/0');
  await birthday.press('2');
  await expect(birthday).toHaveValue('29/02');
  await editor.getByRole('button', { name: 'Save birthday' }).click();
  await page.getByRole('button', { name: /Leap birthday, 29 February/ }).click();
  await expect(editor.locator('.showcase-facts')).toContainText('29 February');
  await expect(editor.locator('.showcase-facts')).not.toContainText('2000');
  await editor.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(editor.getByLabel('Birthday (DD/MM)')).toHaveValue('29/02');
  await editor.getByRole('button', { name: 'Save birthday' }).click();
  await expect(page.getByRole('button', { name: /Leap birthday, 29 February/ })).toBeVisible();
});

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
  await editor.getByLabel('Birthday (DD/MM)').fill(today.slice(8, 10) + '/' + today.slice(5, 7));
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
  await page.getByRole('dialog', { name: 'Day details' }).getByRole('button', { name: 'Close day details' }).click();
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

test('stacked calendar keeps Today close without a divider and leaves room for clear month', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const clear = page.locator('#clear-day');
  const day = page.locator('.day-card');
  for (const width of [750, 900, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await expect(page.locator('.right-column')).toHaveCSS('border-top-width', '0px');
      const clearBox = (await clear.boundingBox())!;
      const dayBox = (await day.boundingBox())!;
      const gap = dayBox.y - (clearBox.y + clearBox.height);
      expect(gap).toBeGreaterThanOrEqual(12);
      expect(gap).toBeLessThanOrEqual(20);
      await clear.focus();
      const monthBox = (await page.locator('#clear-month').boundingBox())!;
      const expandedDayBox = (await day.boundingBox())!;
      expect(expandedDayBox.y).toBeGreaterThanOrEqual(monthBox.y + monthBox.height);
      await page.keyboard.press('Escape');
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.right-column')).toHaveCSS('border-left-width', '1px');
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
  await expect(day.getByRole('button', { name: 'Mark incomplete Plan the week' })).toBeVisible();
  await expect(day.getByRole('button', { name: /Mark (in)?complete Coffee with Anna/ })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: /Coffee with Anna/ })).not.toHaveClass(/done/);
  await expect(grid.locator('.done')).toHaveCount(1);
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
