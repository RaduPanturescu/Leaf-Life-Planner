import { expect, test } from '@playwright/test';

test('profile requires an explicit gesture and saves per-device reminder choices', async ({ page }) => {
  let saved: Record<string, unknown> | null = null;
  let requests = 0;
  await page.addInitScript(() => {
    const subscription = {
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
        keys: { p256dh: 'synthetic', auth: 'synthetic' } }),
      unsubscribe: async () => true
    };
    const registration = { scope: location.origin + '/', update: async () => {}, pushManager: {
      getSubscription: async () => null, subscribe: async () => subscription
    } };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      register: async () => registration, getRegistration: async () => registration,
      ready: Promise.resolve(registration)
    } });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
    Object.defineProperty(window, 'Notification', { configurable: true, value: class {
      static async requestPermission() {
        (window as any).__leafPermissionRequests = ((window as any).__leafPermissionRequests || 0) + 1;
        return 'granted';
      }
    } });
  });
  await page.route('**/push*', async (route) => {
    const request = route.request();
    expect(request.headers()['x-leaf-account']).toBeTruthy();
    if (request.method() === 'GET') return route.fulfill({ json: { publicKey: 'BA', settings: saved } });
    if (request.method() === 'POST') {
      requests++;
      saved = request.postDataJSON();
      return route.fulfill({ json: { ok: true } });
    }
    saved = null;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'Open account profile' }).click();
  await expect(page.getByLabel('Event reminder time')).toHaveValue('09:00');
  await expect(page.getByLabel('Task reminder time')).toHaveValue('09:00');
  await expect(page.getByLabel('Birthday reminder time')).toHaveValue('09:00');
  await expect(page.getByLabel('Birthday reminders')).not.toBeChecked();
  await expect(page.getByText(/people and pet birthdays one day in advance/)).toBeVisible();
  expect(await page.evaluate(() => (window as any).__leafPermissionRequests || 0)).toBe(0);
  await page.getByLabel('Event reminders').check();
  await page.getByLabel('Event reminder time').fill('08:15');
  await page.getByRole('button', { name: 'Enable reminders', exact: true }).click();
  await expect(page.getByText('Reminders enabled on this device.')).toBeVisible();
  expect(requests).toBe(1);
  expect(saved).toMatchObject({
    eventEnabled: true, todoEnabled: false, birthdayEnabled: false,
    eventTime: '08:15', todoTime: '09:00', birthdayTime: '09:00'
  });
  expect(await page.evaluate(() => (window as any).__leafPermissionRequests)).toBe(1);
  await page.getByRole('button', { name: 'Turn off reminders' }).click();
  await expect(page.getByText('Reminders disabled on this device.')).toBeVisible();
});

test('a missing browser subscription can be re-enabled without losing settings', async ({ page }) => {
  await page.addInitScript(() => {
    const subscription = {
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
        keys: { p256dh: 'synthetic', auth: 'synthetic' } })
    };
    const registration = { scope: location.origin + '/', update: async () => {}, pushManager: {
      getSubscription: async () => sessionStorage.getItem('mock-subscription') ? subscription : null,
      subscribe: async () => {
        sessionStorage.setItem('mock-subscription', 'active');
        return subscription;
      }
    } };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      register: async () => registration, getRegistration: async () => registration,
      ready: Promise.resolve(registration)
    } });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
    Object.defineProperty(window, 'Notification', { configurable: true, value: class {
      static async requestPermission() { return 'granted'; }
    } });
  });
  let saves = 0;
  await page.route('**/push*', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: {
      publicKey: 'BA', settings: {
        eventEnabled: true, todoEnabled: false, birthdayEnabled: true,
        eventTime: '08:15', todoTime: '09:00', birthdayTime: '07:30',
        timezone: 'UTC'
      }
    } });
    saves++;
    expect(route.request().postDataJSON()).toMatchObject({
      eventEnabled: true, todoEnabled: false, birthdayEnabled: true,
      eventTime: '08:15', todoTime: '09:00', birthdayTime: '07:30'
    });
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open account profile' }).click();
  await expect(page.getByText('Browser subscription missing. Enable reminders again.')).toBeVisible();
  await expect(page.getByLabel('Event reminders')).toBeChecked();
  await expect(page.getByLabel('Birthday reminders')).toBeChecked();
  await expect(page.getByLabel('Birthday reminder time')).toHaveValue('07:30');
  await page.getByRole('button', { name: 'Enable reminders', exact: true }).click();
  await expect(page.getByText('Reminders enabled on this device.')).toBeVisible();
  expect(saves).toBe(1);

  await page.evaluate(() => sessionStorage.removeItem('mock-subscription'));
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Browser subscription missing. Enable reminders again.')).toBeVisible();
  await page.getByRole('button', { name: 'Enable reminders', exact: true }).click();
  await expect(page.getByText('Reminders enabled on this device.')).toBeVisible();
  expect(saves).toBe(2);
});

test('birthday-only reminders can be enabled, loaded, updated and disabled', async ({ page }) => {
  await page.addInitScript(() => {
    const subscription = {
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
        keys: { p256dh: 'synthetic', auth: 'synthetic' } }),
      unsubscribe: async () => { sessionStorage.removeItem('mock-subscription'); return true; }
    };
    const registration = { scope: location.origin + '/', update: async () => {}, pushManager: {
      getSubscription: async () => sessionStorage.getItem('mock-subscription') ? subscription : null,
      subscribe: async () => { sessionStorage.setItem('mock-subscription', 'active'); return subscription; }
    } };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      register: async () => registration, getRegistration: async () => registration,
      ready: Promise.resolve(registration)
    } });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: class {} });
    Object.defineProperty(window, 'Notification', { configurable: true, value: class {
      static async requestPermission() { return 'granted'; }
    } });
  });
  let saved: Record<string, unknown> | null = null;
  let failSave = false;
  await page.route('**/push*', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { publicKey: 'BA', settings: saved } });
    if (request.method() === 'POST' && failSave) return route.fulfill({ status: 500 });
    saved = request.method() === 'POST' ? request.postDataJSON() : null;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  const openProfile = async () => {
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    if (await menu.isVisible()) await menu.click();
    await page.getByRole('button', { name: 'Open account profile' }).click();
  };
  await openProfile();
  await page.getByRole('button', { name: 'Enable reminders', exact: true }).click();
  await expect(page.getByText('Choose events, tasks, or birthdays first.')).toBeVisible();
  await page.getByLabel('Birthday reminders').check();
  await page.getByLabel('Birthday reminder time').fill('07:45');
  await page.getByRole('button', { name: 'Enable reminders', exact: true }).click();
  await expect(page.getByText('Reminders enabled on this device.')).toBeVisible();
  expect(saved).toMatchObject({
    eventEnabled: false, todoEnabled: false, birthdayEnabled: true,
    eventTime: '09:00', todoTime: '09:00', birthdayTime: '07:45'
  });

  await page.reload();
  await openProfile();
  await expect(page.getByLabel('Birthday reminders')).toBeChecked();
  await expect(page.getByLabel('Birthday reminder time')).toHaveValue('07:45');
  await page.getByLabel('Birthday reminder time').fill('06:30');
  failSave = true;
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Could not save reminder settings. Please try again.')).toBeVisible();
  expect(saved).toMatchObject({ birthdayEnabled: true, birthdayTime: '07:45' });
  failSave = false;
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Reminder settings saved.')).toBeVisible();
  expect(saved).toMatchObject({ birthdayEnabled: true, birthdayTime: '06:30' });
  await page.getByLabel('Birthday reminders').uncheck();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText('Reminder settings saved.')).toBeVisible();
  expect(saved).toMatchObject({
    eventEnabled: false, todoEnabled: false, birthdayEnabled: false, birthdayTime: '06:30'
  });
  await page.getByLabel('Birthday reminders').check();
  await page.getByRole('button', { name: 'Turn off reminders' }).click();
  await expect(page.getByText('Reminders disabled on this device.')).toBeVisible();
  await expect(page.getByLabel('Birthday reminders')).not.toBeChecked();
  expect(saved).toBeNull();
});

test('older settings default birthdays off when updating the device time zone', async ({ page }) => {
  await page.addInitScript(() => {
    const subscription = {
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
        keys: { p256dh: 'synthetic', auth: 'synthetic' } })
    };
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } })
    } });
  });
  let saved: Record<string, unknown> | null = null;
  await page.route('**/push*', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: {
      publicKey: 'BA', settings: {
        eventEnabled: true, todoEnabled: false, eventTime: '08:15', todoTime: '09:00',
        timezone: 'different-timezone'
      }
    } });
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: 'Open account profile' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(page.getByLabel('Birthday reminders')).not.toBeChecked();
  await expect(page.getByLabel('Birthday reminder time')).toHaveValue('09:00');
  await expect.poll(() => saved).toMatchObject({
    eventEnabled: true, todoEnabled: false, birthdayEnabled: false,
    eventTime: '08:15', todoTime: '09:00', birthdayTime: '09:00'
  });
});

test('profile settings stay aligned and keyboard accessible across themes and sizes', async ({ page }) => {
  await page.route('**/push?*', (route) => route.fulfill({ json: { publicKey: null, settings: null } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open account profile' }).click();
  const events = page.getByRole('checkbox', { name: 'Event reminders' });
  const tasks = page.getByRole('checkbox', { name: 'Task reminders' });
  const birthdays = page.getByRole('checkbox', { name: 'Birthday reminders' });
  const flight = page.getByRole('checkbox', { name: 'Flight Tracker' });
  await expect(flight).toBeEnabled();

  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      for (const [toggle, time] of [
        [events, page.getByLabel('Event reminder time')],
        [tasks, page.getByLabel('Task reminder time')],
        [birthdays, page.getByLabel('Birthday reminder time')]
      ] as const) {
        const row = toggle.locator('..');
        const [rowBox, toggleBox, timeBox] = await Promise.all([
          row.boundingBox(), toggle.boundingBox(), time.boundingBox()
        ]);
        expect(rowBox && toggleBox && timeBox).toBeTruthy();
        expect(Math.abs(toggleBox!.y + toggleBox!.height / 2 - (timeBox!.y + timeBox!.height / 2))).toBeLessThan(1);
        expect(toggleBox!.x + toggleBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1);
        expect(timeBox!.x + timeBox!.width).toBeLessThanOrEqual(toggleBox!.x);
        expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      }
      const feature = flight.locator('..');
      const [featureBox, flightBox] = await Promise.all([feature.boundingBox(), flight.boundingBox()]);
      expect(featureBox && flightBox).toBeTruthy();
      expect(Math.abs(flightBox!.y + flightBox!.height / 2 - (featureBox!.y + featureBox!.height / 2))).toBeLessThan(1);
      expect(flightBox!.x + flightBox!.width).toBeLessThanOrEqual(featureBox!.x + featureBox!.width + 1);
    }
  }
  await events.focus();
  await page.keyboard.press('Space');
  await expect(events).toBeChecked();
  await page.keyboard.press('Space');
  await expect(events).not.toBeChecked();
  await birthdays.focus();
  await page.keyboard.press('Space');
  await expect(birthdays).toBeChecked();
});

test('profile sections follow the requested layout and share a blurred backdrop', async ({ page }) => {
  await page.route('**/push?*', (route) => route.fulfill({ json: { publicKey: null, settings: null } }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open account profile' }).click();
  const sections = page.locator('#profile-view > .profile-card');
  await expect(sections.locator('h2')).toHaveText([
    'Account details', 'Features', 'Browser reminders', 'Sign-in and security', 'My attachments'
  ]);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      const boxes = await Promise.all((await sections.all()).map((section) => section.boundingBox()));
      expect(boxes.every(Boolean)).toBe(true);
      const [account, features, reminders, security, attachments] = boxes.map((box) => box!);
      if (width > 800) {
        expect(Math.abs(account.y - features.y)).toBeLessThan(1);
        expect(features.x).toBeGreaterThan(account.x + account.width);
        expect(Math.abs(reminders.y - security.y)).toBeLessThan(1);
        expect(reminders.y).toBeGreaterThanOrEqual(account.y + account.height);
        expect(attachments.y).toBeGreaterThanOrEqual(reminders.y + reminders.height);
        expect(attachments.width).toBeGreaterThan(account.width);
      } else {
        for (let index = 1; index < boxes.length; index++)
          expect(boxes[index]!.y).toBeGreaterThanOrEqual(boxes[index - 1]!.y + boxes[index - 1]!.height);
      }
      for (const section of await sections.all()) {
        await expect(section).toHaveCSS('border-top-width', '0px');
        expect(await section.evaluate((element) => {
          const style = getComputedStyle(element, '::before');
          return { blur: style.backdropFilter, pointerEvents: style.pointerEvents };
        })).toEqual({ blur: 'blur(7px)', pointerEvents: 'none' });
      }
    }
  }
});

test('more than three features can be expanded and controlled', async ({ page }) => {
  await page.goto('/?preview=1');
  await page.evaluate(async () => {
    const componentPath = '/src/lib/ProfileFeatures.svelte';
    const runtimePath = '/node_modules/.vite/deps/svelte.js';
    const [{ default: Component }, { mount }] = await Promise.all([
      import(componentPath), import(runtimePath)
    ]);
    const target = document.createElement('div');
    target.id = 'test-profile-features';
    document.querySelector('body')!.appendChild(target);
    const features = Array.from({ length: 5 }, (_, index) => ({
      id: String(index), title: `Example ${index + 1}`, description: 'Example setting',
      enabled: false, disabled: false,
      change: async (enabled: boolean) => { target.dataset.changed = `${index + 1}:${enabled}`; }
    }));
    mount(Component, { target, props: { features } });
  });
  const fixture = page.locator('#test-profile-features');
  await expect(fixture.getByRole('checkbox', { name: 'Example 3' })).toBeVisible();
  await expect(fixture.getByRole('checkbox', { name: 'Example 4' })).toBeHidden();
  const summary = fixture.getByText('More features (2)');
  await summary.focus();
  await page.keyboard.press('Space');
  await expect(fixture.getByRole('checkbox', { name: 'Example 4' })).toBeVisible();
  await fixture.getByRole('checkbox', { name: 'Example 4' }).click();
  await expect(fixture).toHaveAttribute('data-changed', '4:true');
  await summary.click();
  await expect(fixture.getByRole('checkbox', { name: 'Example 4' })).toBeHidden();
});

test('real service worker drops a push for a stale account', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Push injection uses the Chrome DevTools Protocol.');
  await context.grantPermissions(['notifications']);
  await page.goto('/');
  const cdp = await context.newCDPSession(page);
  const registrationId = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const registration = registrations.find((entry) => entry.scopeURL === new URL('/', page.url()).href);
      if (registration && !registration.isDeleted) resolve(registration.registrationId);
    });
  });
  await cdp.send('ServiceWorker.enable');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/push-worker.js', { scope: '/' });
    await navigator.serviceWorker.ready;
  });
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await registrationId,
    data: JSON.stringify({ id: crypto.randomUUID(), account: crypto.randomUUID() })
  });
  await page.waitForTimeout(1000);
  expect(await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).length)).toBe(0);
});
