<script lang="ts">
  import { planner } from './planner.svelte';
  import { size } from './domain';
  import Attachments from './Attachments.svelte';
  let { flightEnabled, flightSettingLoaded, flightSettingBusy, flightSettingError, flightSetting }: {
    flightEnabled: boolean;
    flightSettingLoaded: boolean;
    flightSettingBusy: boolean;
    flightSettingError: string;
    flightSetting: (enabled?: boolean) => Promise<void>;
  } = $props();
  const p = planner();
  let attachments = $derived(
    p.data.items
      .filter((i) => i.files.length)
      .map((item) => ({ item, bytes: item.files.reduce((n, f) => n + f.bytes, 0) }))
      .sort((a, b) => b.bytes - a.bytes)
  );
  let name = $state(p.data.user.name),
    saved = $state(false);
  let photoFiles = $state<File[]>([]),
    photoKeep = $state<string[]>([]),
    photoWorking = $state(false),
    photoMessage = $state(''),
    photoError = $state('');
  const picture = $derived(p.data.user.picture ? [p.data.user.picture] : []);
  async function changePhoto(file: File) {
    photoMessage = '';
    photoError = '';
    await p.send({ op: 'profile_picture', action: 'upload' }, [file]);
    photoMessage = 'Profile picture saved.';
  }
  async function removePhoto() {
    photoMessage = '';
    photoError = '';
    try {
      await p.send({ op: 'profile_picture', action: 'remove' });
      photoMessage = 'Profile picture removed.';
    } catch (e) {
      photoError = (e as Error).message;
    }
  }
</script>

<section id="profile-view" class="profile-view">
  <section class="profile-card">
    <h2>Account details</h2>
    <div class="profile-picture">
      <Attachments
        photo
        compact
        name="your profile"
        existing={picture}
        bind:files={photoFiles}
        bind:keep={photoKeep}
        bind:working={photoWorking}
        onphoto={changePhoto}
        disabled={p.busy}
      />
      <div>
        <strong>Profile picture</strong>
        <p class="muted">Choose a PNG, JPEG or WebP image up to 1 MiB.</p>
        {#if picture.length}
          <button type="button" class="secondary" disabled={p.busy || photoWorking} onclick={removePhoto}>
            Remove picture
          </button>
        {/if}
      </div>
    </div>
    <p class="profile-message" role="status" aria-live="polite">{photoMessage}</p>
    {#if photoError}<p class="error" role="alert">{photoError}</p>{/if}
    <p class="muted">Your email is used to sign in and cannot be changed here.</p>
    <p class="profile-email-label">Email</p>
    <p id="profile-email" class="profile-email">{p.data.user.email}</p>
    <form
      id="profile-name-form"
      onsubmit={async (e) => {
        e.preventDefault();
        saved = await p.act({ op: 'profile', name: name.trim() });
      }}
    >
      <label>
        Display name<input
          name="display_name"
          autocomplete="nickname"
          bind:value={name}
          oninput={() => (saved = false)}
          required
          maxlength="200"
        />
      </label>
      <p class="profile-message" role="status" aria-live="polite">
        {saved && !p.pending && !p.failures.length ? 'Display name saved.' : ''}
      </p>
      <button class="primary" disabled={p.busy}>Save display name</button>
    </form>
  </section>
  <section class="profile-card">
    <h2>Features</h2>
    <label class="flight-setting">
      <input type="checkbox" checked={flightEnabled} disabled={p.data.demo || !flightSettingLoaded || flightSettingBusy}
        onchange={(event) => {
          const enabled = event.currentTarget.checked;
          event.currentTarget.checked = flightEnabled;
          void flightSetting(enabled);
        }} />
      <span>Flight Tracker</span>
    </label>
    <p class="muted">Show your private flight journal in the menu.</p>
    {#if p.data.demo}<p class="muted">Sign in to use Flight Tracker.</p>{/if}
    {#if flightSettingError}
      <p class="error" role="alert">{flightSettingError}</p>
      {#if !flightSettingLoaded}<button type="button" class="secondary" disabled={flightSettingBusy} onclick={() => void flightSetting()}>Retry</button>{/if}
    {/if}
  </section>
  <section class="profile-card">
    <h2>Sign-in and security</h2>
    <p>
      Google manages your password and recovery. Signing out of Access can also sign you out of other
      apps in this organization.
    </p>
    {#if p.data.local}<p>Local session</p>{:else}<a href="/cdn-cgi/access/logout" data-sveltekit-reload>
        Sign out of Access
      </a>{/if}
  </section>

  <style>
    .flight-setting { display: flex; align-items: center; gap: 9px; font-weight: 700; }
    .flight-setting input { width: auto; accent-color: #16856f; }
  </style>
  <section class="profile-card stack">
    <h2>My attachments</h2>
    <p class="muted">Open an entry, remove unneeded files and save to free up space.</p>
    {#each attachments as { item, bytes }}<button class="row line" onclick={() => p.edit(item)}>
        {item.title}<small class="push">{size(bytes)}</small>
      </button>{:else}<small>No files stored.</small>{/each}
  </section>
</section>
