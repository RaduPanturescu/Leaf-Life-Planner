import { expect, test, type Page } from '@playwright/test';

async function addTask(page: Page, title: string, date: string) {
  await page.getByRole('button', { name: 'Add to-do' }).click();
  const editor = page.locator('#item-dialog');
  await editor.getByLabel('Task name').fill(title);
  await editor.getByLabel('Due date').fill(date);
  await editor.getByRole('button', { name: 'Save Item' }).click();
  await expect(editor).toBeHidden();
}

test('overdue tasks prompt one at a time and only explicit actions change them', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.waitForLoadState('networkidle');
  const dates = await page.evaluate(() => {
    const date = new Date();
    const key = () => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
    const today = key();
    date.setDate(date.getDate() - 1);
    const yesterday = key();
    date.setDate(date.getDate() - 1);
    const overdue = key();
    date.setDate(date.getDate() - 1);
    return { today, yesterday, overdue, older: key() };
  });

  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await addTask(page, 'Only one day late', dates.yesterday);
  const prompt = page.getByRole('region', { name: 'Overdue task reminder' });
  await expect(prompt).toHaveCount(0);
  await addTask(page, 'First late task', dates.older);
  await expect(prompt).toContainText('First late task');
  await addTask(page, 'Second late task', dates.overdue);
  await expect(prompt).toHaveCount(1);
  await prompt.getByRole('button', { name: 'Dismiss for today' }).click();
  await expect(prompt).toBeVisible();
  await expect(prompt).not.toContainText('First late task');
  await prompt.getByRole('button', { name: 'Reschedule to today' }).click();
  await expect(prompt).toHaveCount(0);
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await expect(page.locator(`[data-day="${dates.today}"]`)).toContainText('Second late task');
  if (!(await page.locator(`[data-day="${dates.older}"]`).count()))
    await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.locator(`[data-day="${dates.older}"]`)).toContainText('First late task');
});

test('dismissals synchronize across tabs and failed rescheduling remains retryable', async ({ page, context }) => {
  const name = `Overdue sync ${Date.now()}`;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const dates = await page.evaluate(() => {
    const date = new Date();
    const key = () => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')].join('-');
    const today = key();
    date.setDate(date.getDate() - 3);
    return { today, overdue: key() };
  });
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  const existing = await page.locator('#list-items [data-todo-id]').evaluateAll((rows) =>
    rows.map((row) => row.getAttribute('data-todo-id')).filter((id): id is string => !!id));
  await context.route('**/overdue-prompts?*', async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const result = await response.json() as { day: string; dismissed: string[] };
    return route.fulfill({
      status: response.status(),
      json: { ...result, dismissed: [...new Set([...result.dismissed, ...existing])] }
    });
  });
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: 'To-do lists' }).click();
  await addTask(page, name, dates.overdue);
  await expect(page.getByText('Saving changes…')).toHaveCount(0);
  const taskId = await page.locator('#list-items [data-todo-id]').filter({ hasText: name }).getAttribute('data-todo-id');
  expect(taskId).toBeTruthy();
  const prompt = page.getByRole('region', { name: 'Overdue task reminder' });
  await expect(prompt).toContainText(name);
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('region', { name: 'Overdue task reminder' })).toContainText(name);
  await prompt.getByRole('button', { name: 'Dismiss for today' }).click();
  await expect(prompt).toHaveCount(0);
  const synced = second.waitForResponse((response) =>
    response.url().includes('/overdue-prompts?') && response.ok());
  await second.reload();
  expect((await (await synced).json() as { dismissed: string[] }).dismissed).toContain(taskId);
  await expect(second.getByRole('region', { name: 'Overdue task reminder' }).filter({ hasText: name })).toHaveCount(0);
  await second.close();

  const retryName = name + ' retry';
  await addTask(page, retryName, dates.overdue);
  await expect(page.getByText('Saving changes…')).toHaveCount(0);
  await expect(prompt).toContainText(retryName);
  await page.route('**/action', (route) => route.fulfill({
    status: 409, contentType: 'application/json', body: JSON.stringify({ message: 'This entry changed. Reload before editing.' })
  }));
  await prompt.getByRole('button', { name: 'Reschedule to today' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This entry changed' })).toBeVisible();
  await expect(prompt).toContainText(retryName);
  await page.unroute('**/action');
  await prompt.getByRole('button', { name: 'Reschedule to today' }).click();
  await expect(prompt).toHaveCount(0);
  const reloaded = page.waitForResponse((response) =>
    response.url().includes('/overdue-prompts?') && response.ok());
  await page.reload();
  await reloaded;
  await expect(prompt.filter({ hasText: retryName })).toHaveCount(0);
  await page.getByRole('navigation').getByRole('button', { name: 'Overview' }).click();
  await expect(page.locator(`[data-day="${dates.today}"]`)).toContainText(retryName);
});

test('reminder load errors offer retry without replacing other notices', async ({ page }) => {
  let state: 'offline' | 'server-error' | 'healthy' = 'offline';
  await page.route('**/overdue-prompts?*', async (route) => {
    if (state === 'offline') return route.abort('failed');
    if (state === 'server-error')
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
    const day = await page.evaluate(() => {
      const date = new Date();
      return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-');
    });
    return route.fulfill({ json: { day, dismissed: [] } });
  });
  await page.goto('/');
  const loadError = page.getByRole('status').filter({ hasText: 'Could not load overdue reminders' });
  await expect(loadError).toBeVisible();
  const empty = page.locator('.calendar-day:not(:has(.calendar-entry)):not(:has(.more-items))').first();
  await empty.locator('.date-number').click();
  const drawer = page.getByRole('dialog', { name: 'Day details' });
  await drawer.getByRole('button', { name: 'Close day details' }).click();
  await expect(drawer).toHaveCount(0);
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('#clear-day').dispatchEvent('click', { detail: 0 });
  const notice = page.locator('.content > .notice[role="alert"]').filter({ hasText: 'No open items to complete' });
  await expect(notice).toBeVisible();
  state = 'server-error';
  const failure = page.waitForResponse((response) =>
    response.url().includes('/overdue-prompts?') && response.status() === 503);
  await loadError.getByRole('button', { name: 'Retry reminders' }).click();
  await failure;
  await expect(loadError).toHaveCount(1);
  await expect(notice).toBeVisible();
  state = 'healthy';
  await loadError.getByRole('button', { name: 'Retry reminders' }).click();
  await expect(loadError).toHaveCount(0);
  await expect(notice).toBeVisible();
});
