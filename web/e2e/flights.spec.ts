import { expect, test, type Page } from '@playwright/test';

async function profile(page: Page) {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'Open account profile' }).click();
}

async function openFlights(page: Page) {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Flight Tracker' }).click();
}

test('private feature reads reject missing and stale account identities', async ({ page }) => {
  const settingRequest = page.waitForRequest((request) =>
    new URL(request.url()).pathname === '/flight-settings' && request.method() === 'GET', { timeout: 45000 });
  await page.goto('/');
  const account = (await settingRequest).headers()['x-leaf-account'];
  expect(account).toBeTruthy();

  for (const path of ['/flight-settings', '/flights', '/flight-colors', '/investments', '/watchlist', '/investment-history']) {
    for (const identity of [undefined, 'stale-account']) {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (identity) headers['x-leaf-account'] = identity;
      const response = await page.request.get(path, { headers });
      expect(response.status(), `${path} with ${identity ?? 'no account'}`).toBe(409);
      expect((await response.json()).message).toContain('signed-in account changed');
    }
  }
  const current = await page.request.get('/flight-settings', {
    headers: { accept: 'application/json', 'x-leaf-account': account }
  });
  expect(current.status()).toBe(200);
  expect((await page.request.get('/')).status()).toBe(200);

  await page.route('**/flight-settings', (route) => route.continue({
    headers: { ...route.request().headers(), 'x-leaf-account': 'stale-account' }
  }));
  await page.reload();
  await profile(page);
  await expect(page.getByRole('alert').filter({ hasText: 'signed-in account changed' })).toBeVisible();
});

test('profile opt-in persists and a private flight can be added, edited and deleted', async ({ page }) => {
  const airline = `Test Air ${crypto.randomUUID().slice(0, 8)}`;
  const number = `LF${crypto.randomUUID().slice(0, 8)}`;
  await page.goto('/');
  await profile(page);
  const setting = page.getByRole('checkbox', { name: 'Flight Tracker' });
  await expect(setting).toBeEnabled();
  if (await setting.isChecked()) { await setting.click(); await expect(setting).not.toBeChecked(); }
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Flight Tracker' })).toHaveCount(0);
  await setting.click();
  await expect(setting).toBeChecked();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Flight Tracker' })).toHaveCount(1);
  await page.reload();
  await profile(page);
  await expect(setting).toBeChecked();
  await openFlights(page);
  await page.getByRole('button', { name: 'Add flight' }).click();
  let wizard = page.getByRole('dialog', { name: 'Add flight' });
  await wizard.getByLabel('Flight date').fill('2026-03-16');
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('From').fill('BUD');
  await wizard.getByLabel('Destination').fill('IST');
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('Airline').fill(airline);
  await wizard.getByLabel('Flight number').fill(number);
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('Notes').fill('A memorable flight.');
  await wizard.getByRole('button', { name: 'Save flight' }).click();
  await expect(wizard).toBeHidden();
  const entry = page.locator('.flight-entry').filter({ hasText: number });
  await expect(entry).toContainText('BUD');
  await expect(entry).toContainText('A memorable flight.');
  await expect(page.getByRole('heading', { name: 'Flights by airline' })).toBeVisible();
  await expect(page.locator('.flight-legend')).toContainText('100.0%');
  await expect(page.locator('.flight-years')).toContainText('2026');
  await page.getByRole('button', { name: 'Airline colours' }).click();
  const colors = page.getByRole('dialog', { name: 'Airline colours' });
  await colors.getByLabel(`${airline} hex`).fill('#5279d3');
  await colors.getByRole('button', { name: 'Save colours' }).click();
  await expect(colors).toBeHidden();
  await page.reload();
  await openFlights(page);
  await expect(page.getByRole('img', { name: new RegExp(`^${airline}:`) })).toHaveAttribute('stroke', '#5279d3');
  await entry.getByRole('button', { name: /^Edit/ }).click();
  wizard = page.getByRole('dialog', { name: 'Edit flight' });
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('Destination').fill('ADB');
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Save flight' }).click();
  await expect(entry).toContainText('ADB');
  await profile(page);
  await setting.click();
  await expect(setting).not.toBeChecked();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Flight Tracker' })).toHaveCount(0);
  await setting.click();
  await expect(setting).toBeChecked();
  await openFlights(page);
  await expect(entry).toContainText('ADB');
  const remove = entry.getByRole('button', { name: /^Hold to delete flight/ });
  await remove.click();
  await expect(entry).toBeVisible();
  await remove.hover();
  await page.mouse.down();
  await expect(remove).toHaveClass(/holding/);
  await expect(entry).toHaveCount(0);
  await page.mouse.up();
  await profile(page);
  await setting.click();
  await expect(setting).not.toBeChecked();
});

test('profile surfaces an unavailable setting and allows retry', async ({ page }) => {
  await page.route('**/flight-settings', (route) => route.fulfill({ status: 503, json: { message: 'Setting unavailable.' } }));
  await page.goto('/');
  await profile(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Setting unavailable.' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Flight Tracker' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
});

test('a failed preference change does not enable the tracker', async ({ page }) => {
  await page.route('**/flight-settings', (route) => route.request().method() === 'GET'
    ? route.fulfill({ json: { enabled: false } })
    : route.fulfill({ status: 503, json: { message: 'Could not save setting.' } }));
  await page.goto('/');
  await profile(page);
  const setting = page.getByRole('checkbox', { name: 'Flight Tracker' });
  await expect(setting).toBeEnabled();
  await setting.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save setting.' })).toBeVisible();
  await expect(setting).not.toBeChecked();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Flight Tracker' })).toHaveCount(0);
});

test('flight journal and wizard fit a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.route('**/flight-settings', (route) => route.fulfill({ json: { enabled: true } }));
  await page.route('**/flights', (route) => route.fulfill({ json: { flights: [
    { id: '00000000-0000-4000-8000-000000000002', date: '2027-01-01', origin: 'IST', destination: 'BUD',
      airline: '', flightNumber: '', notes: '', updatedAt: '2027-01-01T00:00:00.000Z' },
    { id: '00000000-0000-4000-8000-000000000001', date: '2026-03-16', origin: 'BUD', destination: 'IST',
      airline: 'Leaf Air', flightNumber: 'LF123', notes: '', updatedAt: '2026-03-16T00:00:00.000Z' }
  ] } }));
  await page.goto('/');
  await openFlights(page);
  await expect(page.getByRole('heading', { name: 'Flights by year' })).toBeVisible();
  const blur = await page.locator('.flight-journal').evaluate((element) => {
    const style = getComputedStyle(element, '::before');
    return { filter: style.backdropFilter, events: style.pointerEvents };
  });
  expect(blur).toEqual({ filter: 'blur(7px)', events: 'none' });
  await expect(page.locator('.flight-journal .flight-entry').first()).toBeVisible();
  await expect(page.locator('.flight-legend')).toContainText('Unknown airline');
  await expect(page.locator('.flight-legend')).toContainText('50.0%');
  await expect(page.locator('.flight-years')).toContainText('2027');
  await expect(page.locator('.flight-entry-main > span:first-of-type')).toHaveText(['16 Mar 2026', '1 Jan 2027']);
  await expect(page.locator('.flight-segment').first()).toHaveCSS('transition-duration', '0s');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Add flight' }).click();
  const wizard = page.getByRole('dialog', { name: 'Add flight' });
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await expect(wizard.getByRole('alert')).toContainText('Enter both');
  await expect.poll(() => wizard.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await wizard.getByRole('button', { name: 'Cancel' }).click();
});

test('an interrupted flight save warns that its outcome is uncertain', async ({ page }) => {
  await page.route('**/flight-settings', (route) => route.fulfill({ json: { enabled: true } }));
  await page.route('**/flights', (route) => route.request().method() === 'GET'
    ? route.fulfill({ json: { flights: [] } }) : route.abort('failed'));
  await page.goto('/');
  await openFlights(page);
  await page.getByRole('button', { name: 'Add flight' }).click();
  const wizard = page.getByRole('dialog', { name: 'Add flight' });
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByLabel('From').fill('BUD');
  await wizard.getByLabel('Destination').fill('IST');
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Save flight' }).click();
  await expect(wizard.getByRole('alert')).toContainText('may have completed');
});

test('flight deletion supports cancelled holds, keyboard holds and accessible confirmation', async ({ page }) => {
  let flights = [
    { id: '00000000-0000-4000-8000-000000000001', date: '2026-03-16', origin: 'BUD', destination: 'IST',
      airline: 'Leaf Air', flightNumber: 'LF123', notes: '', updatedAt: '2026-03-16T00:00:00.000Z' },
    { id: '00000000-0000-4000-8000-000000000002', date: '2026-03-17', origin: 'IST', destination: 'BUD',
      airline: 'Leaf Air', flightNumber: 'LF124', notes: '', updatedAt: '2026-03-17T00:00:00.000Z' }
  ];
  await page.route('**/flight-settings', (route) => route.fulfill({ json: { enabled: true } }));
  await page.route('**/flight-colors', (route) => route.fulfill({ json: { colors: [] } }));
  await page.route('**/flights', (route) => {
    if (route.request().method() === 'POST') {
      const request = route.request().postDataJSON() as { action: string; id: string };
      if (request.action === 'delete') flights = flights.filter((flight) => flight.id !== request.id);
    }
    return route.fulfill({ json: { flights } });
  });
  await page.goto('/');
  await openFlights(page);
  const first = page.locator('.flight-entry').filter({ hasText: 'LF123' });
  const firstDelete = first.getByRole('button', { name: /^Hold to delete flight/ });
  await firstDelete.click();
  await expect(first).toBeVisible();
  await firstDelete.focus();
  await page.keyboard.down('Enter');
  await expect(firstDelete).toHaveClass(/holding/);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(1300);
  await expect(first).toBeVisible();
  await page.keyboard.down('Enter');
  await expect(first).toHaveCount(0);
  await page.keyboard.up('Enter');

  const second = page.locator('.flight-entry').filter({ hasText: 'LF124' });
  const secondDelete = second.getByRole('button', { name: /^Hold to delete flight/ });
  page.once('dialog', (dialog) => dialog.dismiss());
  await secondDelete.evaluate((button: HTMLButtonElement) => button.click());
  await expect(second).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await secondDelete.evaluate((button: HTMLButtonElement) => button.click());
  await expect(second).toHaveCount(0);
});

test('airline colours preview, cancel, save and persist while chart segments highlight', async ({ page }) => {
  let colors: { key: string; color: string }[] = [];
  let failNext = true;
  await page.route('**/flight-settings', (route) => route.fulfill({ json: { enabled: true } }));
  await page.route('**/flights', (route) => route.fulfill({ json: { flights: [
    { id: '00000000-0000-4000-8000-000000000001', date: '2026-03-16', origin: 'BUD', destination: 'IST',
      airline: 'Leaf Air', flightNumber: 'LF123', notes: '', updatedAt: '2026-03-16T00:00:00.000Z' },
    { id: '00000000-0000-4000-8000-000000000002', date: '2026-03-17', origin: 'IST', destination: 'BUD',
      airline: 'Sky Air', flightNumber: 'SA123', notes: '', updatedAt: '2026-03-17T00:00:00.000Z' }
  ] } }));
  await page.route('**/flight-colors', (route) => {
    if (route.request().method() === 'POST') {
      if (failNext) {
        failNext = false;
        return route.fulfill({ status: 503, json: { message: 'Colour save failed.' } });
      }
      const updates = (route.request().postDataJSON().colors as typeof colors)
        .map((item) => ({ ...item, key: item.key.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en') }));
      colors = [...colors.filter((item) => !updates.some((update) => update.key === item.key)), ...updates];
    }
    return route.fulfill({ json: { colors } });
  });
  await page.goto('/');
  await openFlights(page);
  const graph = page.getByRole('group', { name: 'Airline share of recorded flights' });
  const segment = page.locator('.flight-donut circle[aria-label^="Leaf Air:"]');
  const initial = await segment.getAttribute('stroke');
  const box = await graph.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.85, box!.y + box!.height * 0.5);
  await expect(segment).toHaveClass(/flight-segment-active/);
  await expect.poll(() => segment.evaluate((node) =>
    new DOMMatrix(getComputedStyle(node).transform).a)).toBeGreaterThan(1.02);
  const grown = await segment.boundingBox();
  expect(grown).not.toBeNull();
  expect(Math.abs(grown!.x + grown!.width / 2 - (box!.x + box!.width / 2))).toBeLessThan(0.5);
  expect(Math.abs(grown!.y + grown!.height / 2 - (box!.y + box!.height / 2))).toBeLessThan(0.5);
  await expect(segment).toHaveCSS('transition-duration', '0.4s, 0.4s, 0.4s');
  await expect(page.locator('.flight-donut-center')).toContainText('Leaf Air');
  await expect(page.locator('.flight-legend li').filter({ hasText: 'Leaf Air' })).toHaveClass(/flight-legend-active/);
  await page.mouse.move(0, 0);
  await segment.focus();
  await expect(segment).toHaveClass(/flight-segment-active/);
  await expect(page.locator('.flight-donut-center')).toContainText('50.0%');
  await page.getByRole('button', { name: 'Airline colours' }).click();
  const dialog = page.getByRole('dialog', { name: 'Airline colours' });
  const picker = dialog.getByLabel('Leaf Air', { exact: true });
  const hex = dialog.getByLabel('Leaf Air hex');
  await picker.fill('#7847bc');
  await expect(hex).toHaveValue('#7847bc');
  await expect(segment).toHaveAttribute('stroke', '#7847bc');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(segment).toHaveAttribute('stroke', initial!);
  await page.getByRole('button', { name: 'Airline colours' }).click();
  await hex.fill('#zz');
  await expect(dialog.getByRole('button', { name: 'Save colours' })).toBeDisabled();
  await hex.fill('#ea5134');
  await expect(picker).toHaveValue('#ea5134');
  await dialog.getByRole('button', { name: 'Save colours' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Colour save failed.');
  await expect(segment).toHaveAttribute('stroke', '#ea5134');
  await dialog.getByRole('button', { name: 'Save colours' }).click();
  await expect(dialog).toBeHidden();
  await expect(segment).toHaveAttribute('stroke', '#ea5134');
  await page.reload();
  await openFlights(page);
  await expect(segment).toHaveAttribute('stroke', '#ea5134');
  await page.getByRole('button', { name: 'Airline colours' }).click();
  await expect(hex).toHaveValue('#ea5134');
  await dialog.getByRole('button', { name: 'Reset colours' }).click();
  await expect(hex).toHaveValue(initial!);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(segment).toHaveAttribute('stroke', '#ea5134');
});
