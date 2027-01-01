<script lang="ts">
  import { onMount } from 'svelte';
  let { account, demo }: { account: string; demo: boolean } = $props();
  let eventEnabled = $state(false), todoEnabled = $state(false), birthdayEnabled = $state(false);
  let eventTime = $state('09:00'), todoTime = $state('09:00'), birthdayTime = $state('09:00');
  let publicKey = $state<string | null>(null), id = $state(''), active = $state(false);
  let busy = $state(false), loaded = $state(false), message = $state('');
  const headers = () => ({ 'x-leaf-account': account });
  function localId() {
    try {
      const stored = JSON.parse(localStorage.getItem('leaf-push-device') || 'null');
      return stored?.account === account && typeof stored.id === 'string' ? stored.id : '';
    } catch { return ''; }
  }
  function bytes(value: string) {
    const decoded = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(decoded, (char) => char.charCodeAt(0));
  }
  async function check(response: Response) {
    if (!response.ok) throw new Error(response.status === 409
      ? 'The signed-in account changed. Reload before continuing.'
      : 'Could not save reminder settings. Please try again.');
    return response;
  }
  async function load() {
    id = localId();
    const result = await (await check(await fetch('/push?id=' + encodeURIComponent(id), {
      headers: headers(), cache: 'no-store'
    }))).json() as { publicKey: string | null; settings: null | {
      eventEnabled: boolean; todoEnabled: boolean; birthdayEnabled?: boolean;
      eventTime: string; todoTime: string; birthdayTime?: string; timezone: string;
    } };
    publicKey = result.publicKey;
    if (result.settings) {
      eventEnabled = result.settings.eventEnabled;
      todoEnabled = result.settings.todoEnabled;
      birthdayEnabled = result.settings.birthdayEnabled ?? false;
      eventTime = result.settings.eventTime;
      todoTime = result.settings.todoTime;
      birthdayTime = result.settings.birthdayTime ?? '09:00';
      const registration = 'serviceWorker' in navigator
        ? await navigator.serviceWorker.getRegistration('/') : undefined;
      const subscription = await registration?.pushManager.getSubscription();
      active = !!subscription;
      if (!subscription) message = 'Browser subscription missing. Enable reminders again.';
      else if (result.settings.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone)
        await save(subscription);
    }
    loaded = true;
  }
  onMount(() => {
    if (demo) { loaded = true; return; }
    void load().catch(() => { loaded = true; message = 'Could not load reminder settings.'; });
  });
  async function save(subscription: PushSubscription) {
    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('Invalid browser subscription.');
    await check(await fetch('/push', {
      method: 'POST', headers: { ...headers(), 'content-type': 'application/json' },
      body: JSON.stringify({ id, endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        eventEnabled, todoEnabled, birthdayEnabled, eventTime, todoTime, birthdayTime })
    }));
  }
  async function enable() {
    message = '';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      message = 'Push is unavailable here. On iPhone or iPad, add Leaf to the Home Screen and open it there.';
      return;
    }
    if (!eventEnabled && !todoEnabled && !birthdayEnabled) {
      message = 'Choose events, tasks, or birthdays first.'; return;
    }
    if (!publicKey) { message = 'Reminders are not configured on this server.'; return; }
    // Permission must be requested directly from the user gesture, especially on iOS.
    const permission = Notification.requestPermission();
    busy = true;
    try {
      if (await permission !== 'granted') throw new Error('Notification permission was not granted.');
      const registration = await navigator.serviceWorker.register('/push-worker.js', { scope: '/' });
      const ready = await navigator.serviceWorker.ready;
      if (ready.scope !== registration.scope) throw new Error('Could not activate the reminder worker.');
      const subscription = await registration.pushManager.getSubscription() ??
        await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
      if (!id) id = crypto.randomUUID();
      await save(subscription);
      localStorage.setItem('leaf-push-device', JSON.stringify({ account, id }));
      active = true;
      message = 'Reminders enabled on this device.';
    } catch (e) { message = (e as Error).message || 'Could not enable reminders.'; }
    finally { busy = false; }
  }
  async function update() {
    busy = true; message = '';
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (!registration || !subscription) {
        active = false;
        throw new Error('Browser subscription missing. Enable reminders again.');
      }
      if (birthdayEnabled) await registration.update();
      await save(subscription);
      message = 'Reminder settings saved.';
    } catch (e) { message = (e as Error).message || 'Could not save settings.'; }
    finally { busy = false; }
  }
  async function disable() {
    busy = true; message = '';
    try {
      await check(await fetch('/push?id=' + encodeURIComponent(id), { method: 'DELETE', headers: headers() }));
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      await subscription?.unsubscribe();
      localStorage.removeItem('leaf-push-device');
      active = false; id = ''; eventEnabled = false; todoEnabled = false; birthdayEnabled = false;
      message = 'Reminders disabled on this device.';
    } catch (e) { message = (e as Error).message || 'Could not disable reminders.'; }
    finally { busy = false; }
  }
</script>

<section class="profile-card">
  <h2>Browser reminders</h2>
  <p class="profile-settings-hint">Events and tasks on the day; people and pet birthdays one day in advance, in this device's time zone.</p>
  <div class="profile-settings-list">
    <div class="profile-setting-row profile-reminder-row">
      <label for="event-reminders">Event reminders</label>
      <input type="time" aria-label="Event reminder time" bind:value={eventTime} disabled={busy || demo} />
      <input id="event-reminders" class="profile-toggle" type="checkbox" bind:checked={eventEnabled} disabled={busy || demo} />
    </div>
    <div class="profile-setting-row profile-reminder-row">
      <label for="task-reminders">Task reminders</label>
      <input type="time" aria-label="Task reminder time" bind:value={todoTime} disabled={busy || demo} />
      <input id="task-reminders" class="profile-toggle" type="checkbox" bind:checked={todoEnabled} disabled={busy || demo} />
    </div>
    <div class="profile-setting-row profile-reminder-row">
      <label for="birthday-reminders">Birthday reminders</label>
      <input type="time" aria-label="Birthday reminder time" bind:value={birthdayTime} disabled={busy || demo} />
      <input id="birthday-reminders" class="profile-toggle" type="checkbox" bind:checked={birthdayEnabled} disabled={busy || demo} />
    </div>
  </div>
  <div class="profile-settings-actions">
    {#if active}
      <button type="button" class="primary" disabled={busy} onclick={update}>Save changes</button>
      <button type="button" class="secondary" disabled={busy} onclick={disable}>Turn off reminders</button>
    {:else}
      <button type="button" class="primary" disabled={busy || demo || !loaded} onclick={enable}>Enable reminders</button>
    {/if}
  </div>
  <p class="profile-settings-status" role="status" aria-live="polite">{message}</p>
</section>
