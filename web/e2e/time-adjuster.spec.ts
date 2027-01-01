import { expect, test, type Page } from '@playwright/test';

const drawer = (page: Page) => page.getByRole('dialog', { name: 'Day details' });

async function openProfile(page: Page) {
  await page.getByRole('button', { name: 'Open account profile' }).click();
}

async function openToday(page: Page) {
  await page.locator('.calendar-day.selected .date-number').click();
  await expect(drawer(page)).toBeVisible();
}

test('time-sensitive adjustment is opt-in and persists scheduled task changes', async ({ page }) => {
  test.setTimeout(120000);
  const suffix = crypto.randomUUID().slice(0, 8);
  const first = `Adjust first ${suffix}`;
  const second = `Adjust second ${suffix}`;
  let account = '';
  const reset = async () => {
    const response = await page.request.post('http://127.0.0.1:5196/time-sensitive-settings', {
      headers: {
        origin: 'http://127.0.0.1:5196', 'x-leaf-account': account, 'content-type': 'application/json'
      },
      data: { enabled: false }
    });
    expect(response.ok(), await response.text()).toBe(true);
  };

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 844 });
  const dayOffset = parseInt(suffix, 16) % (50 * 365);
  await page.clock.setFixedTime(new Date(2040, 0, 1 + dayOffset, 10, 30));
  const settingRequest = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/time-sensitive-settings' && request.method() === 'GET',
    { timeout: 45000 }
  );
  try {
    await page.goto('/');
    expect(new URL(page.url()).origin).toBe('http://127.0.0.1:5196');
    account = (await settingRequest).headers()['x-leaf-account'];
    expect(account).toBeTruthy();
    await reset();
    await page.reload();
    await page.waitForLoadState('networkidle');

    await openProfile(page);
    const toggle = page.getByRole('checkbox', { name: /Time-sensitive task adjuster/ });
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
    for (const title of [first, second]) {
      await page.getByRole('button', { name: 'Add to-do' }).click();
      const editor = page.locator('#item-dialog');
      await editor.getByLabel('Task name').fill(title);
      await expect(editor.getByLabel('Due date')).toHaveValue('');
      await editor.getByRole('button', { name: 'Save Item' }).click();
      await expect(editor).toBeHidden();
    }
    await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
    await openToday(page);
    const panel = drawer(page);
    for (const [title, key] of [[first, 'ArrowDown'], [second, 'Shift+ArrowDown']]) {
      const handle = panel.getByRole('button', {
        name: `Schedule ${title}; drag to a time or use arrow keys`
      });
      await handle.focus();
      await page.keyboard.press(key);
      await expect(panel.locator('.day-timed-entry').filter({ hasText: title })).toHaveCount(1);
    }
    const firstBlock = panel.locator('.day-timed-entry').filter({ hasText: first });
    const secondBlock = panel.locator('.day-timed-entry').filter({ hasText: second });
    await expect(firstBlock).toContainText('09:15–10:15');
    await expect(secondBlock).toContainText('10:00–11:00');
    await firstBlock.getByRole('button', { name: `Mark complete ${first} scheduled occurrence` }).click();
    await expect(firstBlock.getByRole('button', {
      name: `Mark incomplete ${first} scheduled occurrence`
    })).toBeVisible();
    await expect(firstBlock).toContainText('09:15–10:15');
    await expect(secondBlock).toContainText('10:00–11:00');
    await firstBlock.getByRole('button', { name: `Mark incomplete ${first} scheduled occurrence` }).click();
    await expect(firstBlock.getByRole('button', {
      name: `Mark complete ${first} scheduled occurrence`
    })).toBeVisible();
    await expect(page.locator('.sync-status')).toHaveCount(0);

    await panel.getByRole('button', { name: 'Close day details' }).click();
    await openProfile(page);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    await page.reload();
    await page.waitForLoadState('networkidle');
    await openProfile(page);
    await expect(toggle).toBeChecked();
    await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
    await openToday(page);
    await expect(firstBlock).toContainText('09:15–10:15');
    await expect(secondBlock).toContainText('10:00–11:00');
    await firstBlock.getByRole('button', { name: `View ${first} scheduled occurrence` }).click();
    const occurrence = page.locator('#item-dialog');
    const adjusted = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/action' &&
      response.request().method() === 'POST' &&
      (response.request().postData() ?? '').includes('"task_adjust"')
    );
    await page.route('**/time-sensitive-settings', async (route) => {
      if (route.request().method() === 'GET')
        await page.clock.setFixedTime(new Date(2040, 0, 1 + dayOffset, 10, 45));
      await route.continue();
    });
    await occurrence.getByRole('button', { name: 'Mark complete', exact: true }).click();
    const result = await adjusted;
    expect(result.ok(), await result.text()).toBe(true);
    await expect(occurrence.getByRole('button', { name: 'Mark incomplete', exact: true })).toBeVisible();
    await occurrence.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(occurrence.getByLabel('Duration', { exact: true })).toHaveValue('01:15');
    await occurrence.getByRole('button', { name: 'Save Item' }).click();
    await expect(occurrence).toBeHidden();
    await expect(firstBlock).toContainText('09:15–10:30');
    await expect(secondBlock).toContainText('10:30–11:30');
    await expect(firstBlock.getByRole('button', {
      name: `Mark incomplete ${first} scheduled occurrence`
    })).toBeVisible();
    await expect(page.locator('.sync-status')).toHaveCount(0);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await openToday(page);
    await expect(firstBlock).toContainText('09:15–10:30');
    await expect(secondBlock).toContainText('10:30–11:30');
    await expect(firstBlock.getByRole('button', {
      name: `Mark incomplete ${first} scheduled occurrence`
    })).toBeVisible();
  } finally {
    if (account) await reset();
  }
});
