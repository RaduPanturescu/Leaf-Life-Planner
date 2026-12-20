<script lang="ts">
  import { setContext, onMount, untrack } from 'svelte';
  import { fly } from 'svelte/transition';

  import { labels, type View, type Snapshot } from '$lib/model';
  import { Planner } from '$lib/planner.svelte';
  import { dayKey, formatDate } from '$lib/domain';
  import Calendar from '$lib/Calendar.svelte';
  import Lists from '$lib/Lists.svelte';
  import Records from '$lib/Records.svelte';
  import Loans from '$lib/Loans.svelte';
  import Budget from '$lib/Budget.svelte';
  import Editor from '$lib/Editor.svelte';
  import Admin from '$lib/Admin.svelte';
  import Profile from '$lib/Profile.svelte';
  import '../style.css';
  let { data }: { data: Snapshot } = $props();
  const p = setContext('leaf', new Planner(untrack(() => data)));
  $effect(() => {
    p.data = data;
  });
  let dark = $state(false),
    menu = $state(false);
  const nav = {
    calendar: '▦',
    todo: '☑',
    shopping: '◫',
    anniversary: '♡',
    document: '▤',
    vehicle: '◇',
    medication: '✚',
    pet: '♧',
    budget: '€',
    loan: '⌂',
    admin: '⚙'
  };
  const names = { ...labels, calendar: 'Overview', profile: 'My account', admin: 'Administration' };
  const groups = {
    calendar: 'Workspace',
    document: 'Life admin',
    budget: 'Your finances',
    admin: 'Administration'
  };
  const keys = Object.keys(nav) as (keyof typeof nav)[];
  let count = $derived(p.data.items.filter((i) => i.kind === p.view).length);
  let user = $derived(p.data.user);
  let name = $derived(user.name || user.email);
  function navigate(view: View) {
    p.view = view;
    menu = false;
    p.notice = '';
    window.scrollTo(0, 0);
  }
  function theme(value: boolean) {
    dark = value;
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute('content', value ? '#141718' : '#ffffff');
    document.documentElement.dataset.theme = value ? 'dark' : 'light';
  }
  onMount(() => {
    p.today = p.month = p.selected = dayKey();
    const timer = setInterval(() => (p.today = dayKey()), 60000);
    theme(document.documentElement.dataset.theme === 'dark');
    return () => clearInterval(timer);
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape') menu = false;
  }}
/>
{#if menu}<button class="scrim" aria-label="Close navigation" onclick={() => (menu = false)}
  ></button>{/if}
<div class="app">
  <aside class={['sidebar', { open: menu }]} id="sidebar">
    <div class="brand">
      <img class="brand-icon" src="/icon.svg" alt="" /><span class="brand-wordmark">leaf</span>
    </div>
    <nav>
      {#each keys as key}
        {#if key !== 'admin' || user.admin}
          {#if key in groups}<p class={['nav-label', { 'nav-section': key !== 'calendar' }]}>
              {groups[key as keyof typeof groups].toUpperCase()}
            </p>{/if}
          <button
            class={['nav-item', { active: p.view === key }]}
            aria-label={names[key]}
            aria-current={p.view === key ? 'page' : undefined}
            onclick={() => navigate(key)}
          >
            <span class="nav-icon" aria-hidden="true">{nav[key]}</span>{key === 'admin'
              ? 'Admin'
              : names[key]}
          </button>
        {/if}
      {/each}
    </nav>
    <div class="sidebar-bottom">
      <div class="account">
        <button class="profile-trigger" onclick={() => navigate('profile')}>
          <span class="avatar">{name[0]?.toUpperCase()}</span><span>
            <strong>{name}</strong><small>Account</small>
          </span>
        </button>
        {#if !data.local}<a href="/cdn-cgi/access/logout" data-sveltekit-reload aria-label="Sign out">
            ↗
          </a>{/if}
      </div>
    </div>
  </aside>
  <main
    class="main"
    style:--calendar-event={user.colors.event}
    style:--calendar-todo={user.colors.todo}
    style:--calendar-admin={user.colors.admin}
  >
    <header class="topbar">
      <button
        class="mobile-menu"
        aria-controls="sidebar"
        aria-label="Menu"
        aria-expanded={menu}
        onclick={() => (menu = !menu)}
      >
        ☰
      </button>
      <span>Workspace <span class="crumb">/</span> <strong>{names[p.view]}</strong></span>
      <div class="top-right">
        <span class="today-label">
          {formatDate(p.today, { weekday: 'long', day: 'numeric', month: 'long' })}
        </span>
        <button
          class="theme-toggle"
          aria-pressed={dark}
          aria-label={dark ? 'Light mode' : 'Dark mode'}
          onclick={() => {
            theme(!dark);
            try {
              localStorage.setItem('daymark-theme', dark ? 'dark' : 'light');
            } catch {
              p.notice = 'Your theme preference could not be saved.';
            }
          }}
        >
          <i class="switch-track" aria-hidden="true"><i class="switch-knob"></i></i><span>
            {dark ? 'Light mode' : 'Dark mode'}
          </span>
        </button>
        <span class="top-avatar">{name[0]?.toUpperCase()}</span>
      </div>
    </header>
    <div class="content">
      <div class={['heading', { wrap: p.view === 'loan' }]}>
        <div>
          <h1>{names[p.view]}</h1>
          {#if p.view !== 'loan'}<p class="muted">
              {p.view === 'calendar'
                ? 'Your plans, all in one place.'
                : p.view === 'admin'
                  ? 'Manage registration and account access.'
                  : p.view === 'profile'
                    ? 'Manage your name and attachments.'
                    : 'Keep everything organised in one place.'}
            </p>{/if}
        </div>
        {#if p.view !== 'admin' && p.view !== 'profile'}
          <button
            class="primary magnetic"
            id="new"
            aria-label={p.view === 'loan' ? 'Add property or loan' : 'Add new'}
            onclick={() =>
              p.create(
                p.view === 'calendar' || p.view === 'admin' || p.view === 'profile' ? 'event' : p.view
              )}
          >
            <span class="magnetic-label">
              + {p.view === 'loan'
                ? 'Add property or loan'
                : ['vehicle', 'pet', 'document'].includes(p.view)
                  ? 'Add ' + p.view
                  : 'Add new'}
            </span>
          </button>
        {/if}
      </div>
      {#if data.demo}<div class="notice">Preview only · Changes disappear on reload</div>{/if}
      {#if p.data.spaceWarning}<div class="notice row wrap">
          {p.data.spaceWarning}<button onclick={() => navigate('profile')}>
            Free up space
          </button>{#if user.admin}<button onclick={() => navigate('admin')}>Change limit</button>{/if}
        </div>{/if}
      {#if p.notice}<div class="notice row" role="alert">
          {p.notice}<button class="push" aria-label="Dismiss" onclick={() => (p.notice = '')}>
            ×
          </button>
        </div>{/if}
      {#key p.view}
        <div
          class={{
            'list-view': !['calendar', 'profile', 'admin'].includes(p.view),
            'admin-view': p.view === 'admin'
          }}
          in:fly={{
            y: 5,
            duration:
              typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
                ? 0
                : 150
          }}
        >
          {#if !['calendar', 'profile', 'admin', 'loan'].includes(p.view)}<div class="list-header">
              <h2>{names[p.view]}</h2>
              <span class="count-pill">{count} {count === 1 ? 'item' : 'items'}</span>
            </div>{/if}
          {#if p.view === 'calendar'}<Calendar />
          {:else if p.view === 'profile'}<Profile />
          {:else if p.view === 'admin' && p.data.admin}<Admin admin={p.data.admin} />
          {:else if p.view === 'vehicle' || p.view === 'pet' || p.view === 'document'}<Records />
          {:else if p.view === 'budget'}<Budget />
          {:else if p.view === 'loan'}<Loans />
          {:else}<Lists />{/if}
        </div>
      {/key}
      {#if p.editor}<Editor editor={p.editor} />{/if}
    </div>
  </main>
</div>
