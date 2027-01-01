<script lang="ts">
  import { planner } from './planner.svelte';
  import { GB, size, storageCost } from './domain';
  import type { AdminData } from './model';
  import { untrack } from 'svelte';
  let { admin }: { admin: AdminData } = $props();
  const p = planner();
  let u = $derived(admin.usage);
  let gb = $state(untrack(() => u.cap / GB)),
    confirmed = $state(false),
    email = $state('');
  let paid = $derived(gb > 10 && gb * GB > u.cap);
  let status = $state('');
  function activityTime(seconds: number) {
    return new Date(seconds * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
  async function change() {
    if (await p.act({ op: 'cap', gb, previous: u.cap, rate: u.rate, confirmed })) {
      confirmed = false;
      status = 'Storage limit updated.';
    }
  }
</script>

<section class="admin-section">
  <h2>Registration</h2>
  <p>Control whether new accounts can be created.</p>
  <div class="admin-setting">
    <div class="admin-setting-info">
      <strong>Registration is {admin.registration ? 'open' : 'paused'}</strong>
    </div>
    <button
      class="admin-action"
      disabled={p.busy}
      onclick={() => p.act({ op: 'registration', open: !admin.registration })}
    >
      {admin.registration ? 'Pause registration' : 'Open registration'}
    </button>
  </div>
</section>
<section class="admin-section">
  <h2>Accounts</h2>
  <p>Account access only. Planner contents remain private. Last authenticated activity is recorded at most every 5 minutes and does not indicate who is currently online.</p>
  <form
    class="row wrap"
    onsubmit={async (e) => {
      e.preventDefault();
      if (await p.act({ op: 'allow', email: email.trim() })) email = '';
    }}
  >
    <input
      type="email"
      placeholder="name@example.com"
      aria-label="Allowed email"
      required
      bind:value={email}
    /><button class="primary" disabled={p.busy}>Allow email</button>
  </form>
  {#each admin.accounts as a (a.id)}
    <div class="admin-user" data-item-id={a.id}>
      <div class="admin-user-info">
        <strong>{a.email}</strong><small>
          {a.admin
            ? 'Administrator'
            : !a.allowed
              ? 'Removed'
              : !a.active
                ? 'Disabled'
                : a.enrolled
                  ? 'Active'
                  : 'Awaiting first login'} · {size(a.bytes)}
        </small>
        <small>Last authenticated activity: {admin.activityAvailable === false ? 'Unavailable (migration 0014 required)' : a.lastActivity == null ? 'Never recorded' : activityTime(a.lastActivity)}</small>
      </div>
      {#if a.allowed}
        <button
          class="admin-action"
          title={a.admin ? 'Administrator accounts cannot be disabled.' : undefined}
          disabled={p.busy || a.admin}
          onclick={() => {
            if (!a.active || confirm('Disable ' + a.email + '?'))
              p.act({ op: 'account', id: a.id, action: a.active ? 'disable' : 'enable' });
          }}
        >
          {a.active ? 'Disable' : 'Enable'}
        </button>
        {#if !a.admin}<button
            class="admin-action danger"
            disabled={p.busy}
            onclick={() => {
              if (confirm('Remove ' + a.email + ' from allowed emails? Data will be retained.'))
                p.act({ op: 'account', id: a.id, action: 'remove' });
            }}
          >
            Remove
          </button>{/if}
      {/if}
    </div>
  {/each}
</section>
<form
  class="admin-section stack"
  onsubmit={(e) => {
    e.preventDefault();
    change();
  }}
>
  <h2>Storage and costs</h2>
  <div>
    <div class="row wrap">
      <strong>{size(u.used)} of {size(u.cap)}</strong><small class="push">
        {size(Math.max(0, u.cap - u.used))} available
      </small>
    </div>
    <progress max={u.cap} value={Math.min(u.used, u.cap)}></progress>
  </div>
  {#if u.used >= u.cap * 0.8}<p class="notice">
      {u.used >= u.cap ? 'Uploads paused.' : u.used >= u.cap * 0.95 ? 'Almost full.' : 'Low on space.'} Free
      up space or change the limit.
    </p>{/if}
  {#if u.reserved}<div class="row wrap">
      {size(u.reserved)} pending or awaiting deletion<button
        type="button"
        class="soft"
        onclick={() => p.act({ op: 'cleanup' })}
      >
        Retry cleanup
      </button>
    </div>{/if}
  <button type="button" class="soft" onclick={() => (p.view = 'profile')}>
    Free up space in my files
  </button>
  <label>
    New maximum (GB)<input
      type="number"
      inputmode="numeric"
      min="1"
      max="1000"
      required
      bind:value={gb}
      oninput={() => {
        confirmed = false;
        status = '';
      }}
    />
  </label>
  <div class="stats wrap">
    <div><small>At current usage</small><strong>{storageCost(u.used, u.rate)}</strong></div>
    <div>
      <small>At proposed maximum</small><strong>{gb ? storageCost(gb * GB, u.rate) : '—'}</strong>
    </div>
  </div>
  <p class="muted">
    Monthly storage in USD · R2 Standard includes 10 GB, then ${u.rate} per GB-month. Assumes steady usage
    and no other buckets. Actual charges depend on daily peaks, operations and taxes.
  </p>
  <small>
    This month · {u.writes} / 100,000 writes · {u.reads} / 1,000,000 reads or metadata requests
  </small>
  {#if gb * GB > u.used}<small>Additional capacity after saving · {size(gb * GB - u.used)}</small>{/if}
  {#if gb * GB < u.used}<p>Existing files stay available. New uploads will pause.</p>{/if}
  {#if paid}<label class="row">
      <input type="checkbox" required bind:checked={confirmed} />I accept possible Cloudflare charges
      above the free allowance.
    </label>{/if}
  <div class="row">
    <button class="primary" disabled={p.busy || gb * GB === u.cap || (paid && !confirmed)}>
      Save limit
    </button><span role="status">{status}</span>
  </div>
</form>
