<script lang="ts">
  import { planner } from './planner.svelte';
  import { size } from './domain';
  const p = planner();
  let attachments = $derived(
    p.data.items
      .filter((i) => i.files.length)
      .map((item) => ({ item, bytes: item.files.reduce((n, f) => n + f.bytes, 0) }))
      .sort((a, b) => b.bytes - a.bytes)
  );
  let name = $state(p.data.user.name),
    saved = $state(false);
</script>

<div class="profile-view">
  <form
    class="profile-card stack"
    onsubmit={async (e) => {
      e.preventDefault();
      saved = await p.act({ op: 'profile', name });
    }}
  >
    <h2>Account details</h2>
    <p>{p.data.user.email}</p>
    <label>
      Display name<input bind:value={name} oninput={() => (saved = false)} required maxlength="100" />
    </label>
    <div class="row">
      <button class="primary" disabled={p.busy}>
        Save name
      </button>{#if saved && !p.pending && !p.failures.length}<span role="status"> Saved </span>{/if}
    </div>
    <hr />
    <h3>Sign-in and security</h3>
    <p>
      Google manages your password and recovery. Signing out of Access can also sign you out of other
      apps in this organization.
    </p>
    {#if p.data.local}<p>Local session</p>{:else}<a href="/cdn-cgi/access/logout" data-sveltekit-reload>
        Sign out of Access
      </a>{/if}
  </form>
  <section class="profile-card stack">
    <h2>My attachments</h2>
    <p class="muted">Open an entry, remove unneeded files and save to free up space.</p>
    {#each attachments as { item, bytes }}<button class="row line" onclick={() => p.edit(item)}>
        {item.title}<small class="push">{size(bytes)}</small>
      </button>{:else}<small>No files stored.</small>{/each}
  </section>
</div>
