<script lang="ts">
  import Odometer from '$lib/Odometer.svelte';
  import { setContext, onMount, untrack } from 'svelte';
  import { animateLogo, glide, magnetic, feed, backdrop } from '$lib/motion';
  import { mobileKeyboard } from '$lib/mobile-keyboard';
  import { taskAdjusterSetting } from '$lib/task-adjuster-setting';
  import { listName } from '$lib/shopping';
  import TodayTicker from '$lib/TodayTicker.svelte';
  import OverviewStats from '$lib/OverviewStats.svelte';
  import OverduePrompt from '$lib/OverduePrompt.svelte';
  import LoanSync from '$lib/LoanSync.svelte';
  import ShoppingDialog from '$lib/ShoppingDialog.svelte';

  import { labels, type View, type Snapshot } from '$lib/model';
  import { Planner } from '$lib/planner.svelte';
  import { dayKey, formatDate } from '$lib/domain';
  import Calendar from '$lib/Calendar.svelte';
  import Lists from '$lib/Lists.svelte';
  import Records from '$lib/Records.svelte';
  import Loans from '$lib/Loans.svelte';
  import Budget from '$lib/Budget.svelte';
  import Investments from '$lib/Investments.svelte';
  import Flights from '$lib/Flights.svelte';
  import Editor from '$lib/Editor.svelte';
  import Admin from '$lib/Admin.svelte';
  import Profile from '$lib/Profile.svelte';
  import '../style.css';
  let { data }: { data: Snapshot } = $props();
  const p = setContext('leaf', new Planner(untrack(() => data)));
  $effect(() => {
    const snapshot = data;
    untrack(() => p.receive(snapshot));
  });
  let dark = $state(false),
    menu = $state(false),
    hydrated = $state(false);
  let mobile = $state(false);
  let menuSwipe: { id: number; x: number; y: number; opening: boolean } | undefined;
  function menuSwipeStart(e: TouchEvent) {
    if (!mobile || e.touches.length !== 1 || document.querySelector('dialog[open]')) {
      menuSwipe = undefined;
      return;
    }
    const target = e.target;
    if (!(target instanceof Element) || target.closest('button, a, input, textarea, select, [contenteditable]')) return;
    const touch = e.touches[0];
    if (menu ? !target.closest('.sidebar') : touch.clientX > 24) return;
    menuSwipe = { id: touch.identifier, x: touch.clientX, y: touch.clientY, opening: !menu };
  }
  function menuSwipeEnd(e: TouchEvent) {
    const start = menuSwipe;
    menuSwipe = undefined;
    if (!start || e.touches.length) return;
    const touch = Array.from(e.changedTouches).find((t) => t.identifier === start.id);
    if (!touch) return;
    const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
    if (Math.abs(dx) >= 70 && Math.abs(dx) > Math.abs(dy) * 1.5 && (start.opening ? dx > 0 : dx < 0)) {
      menu = start.opening;
      if (!menu && document.getElementById('sidebar')?.contains(document.activeElement))
        document.getElementById('menu-button')?.focus();
    }
  }
  let flightEnabled = $state(false),
    flightSettingLoaded = $state(false),
    flightSettingBusy = $state(false),
    flightSettingError = $state('');
  let timeAdjusterSettingLoaded = $state(false),
    timeAdjusterSettingBusy = $state(false),
    timeAdjusterSettingError = $state('');
  const nav = {
    calendar: '▦',
    todo: '☑',
    shopping: '◫',
    anniversary: '♡',
    document: '▤',
    vehicle: '',
    medication: '✚',
    pet: '♧',
    flights: '✈',
    budget: '€',
    loan: '',
    investments: '',
    admin: '⚙'
  };
  const names = { ...labels, calendar: 'Overview', profile: 'Profile', admin: 'Admin', investments: 'Investments', flights: 'Flight Tracker' };
  const groups = {
    document: 'Life admin',
    budget: 'Your finances',
    admin: 'Administration'
  };
  const keys = Object.keys(nav) as (keyof typeof nav)[];
  const addLabels: Partial<Record<View, string>> = {
    todo: 'Add to-do',
    shopping: 'Add shopping list',
    anniversary: 'Add birthday',
    document: 'Add document',
    vehicle: 'Add vehicle',
    pet: 'Add pet',
    loan: 'Add property or loan'
  };
  let addLabel = $derived(addLabels[p.view] ?? 'Add new');
  function add(e: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }) {
    const view = p.view;
    if (view === 'document' || view === 'vehicle' || view === 'medication' || view === 'pet')
      e.currentTarget.focus({ preventScroll: true });
    if (view === 'shopping') p.shoppingOpen = true;
    else if (view === 'calendar') p.create('event', p.selected || p.today);
    else if (view !== 'profile' && view !== 'admin' && view !== 'investments' && view !== 'flights') p.create(view);
  }
  const recordList = $derived(p.view === 'document' || p.view === 'pet' || p.view === 'vehicle');
  const showListCount = $derived(!['calendar', 'profile', 'admin', 'budget', 'loan', 'investments', 'flights'].includes(p.view));
  let count = $derived.by(() => {
    const items = p.data.items.filter((i) => i.kind === p.view);
    if (recordList) return items.filter((item) => item.details.entity_type === 'record').length;
    return p.view === 'shopping' ? new Set(items.map(listName)).size : items.length;
  });
  let user = $derived(p.data.user);
  let name = $derived(user.name || user.email);
  function navigate(view: View) {
    if (view === 'todo' && p.view !== 'todo') p.completedExpanded = false;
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
  async function flightSetting(enabled?: boolean) {
    if (flightSettingBusy || p.data.demo) return;
    flightSettingBusy = true;
    flightSettingError = '';
    try {
      const response = await fetch('/flight-settings', enabled === undefined ? {
        headers: { accept: 'application/json', 'x-leaf-account': p.data.user.id }
      } : {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', 'x-leaf-account': p.data.user.id },
        body: JSON.stringify({ enabled })
      });
      if (!response.headers.get('content-type')?.includes('application/json'))
        throw new Error('Session expired. Reload to sign in again.');
      const data: unknown = await response.json();
      if (!response.ok) {
        throw new Error(data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
          ? data.message : 'Could not update the Flight Tracker setting.');
      }
      if (!data || typeof data !== 'object' || !('enabled' in data) || typeof data.enabled !== 'boolean')
        throw new Error('The Flight Tracker setting returned an invalid response.');
      flightEnabled = data.enabled;
      flightSettingLoaded = true;
      if (!flightEnabled && p.view === 'flights') navigate('profile');
    } catch (error) {
      flightSettingError = error instanceof Error ? error.message : 'Could not load the Flight Tracker setting.';
    } finally {
      flightSettingBusy = false;
    }
  }
  async function timeAdjusterSetting(enabled?: boolean) {
    if (timeAdjusterSettingBusy || p.data.demo) return;
    timeAdjusterSettingBusy = true;
    timeAdjusterSettingError = '';
    try {
      p.timeAdjusterEnabled = await taskAdjusterSetting(p.data.user.id, enabled);
      timeAdjusterSettingLoaded = true;
    } catch (error) {
      timeAdjusterSettingError = error instanceof Error ? error.message : 'Could not load the time-sensitive task adjuster setting.';
    } finally {
      timeAdjusterSettingBusy = false;
    }
  }
  onMount(() => {
    hydrated = true;
    const media = matchMedia('(max-width: 700px)');
    const updateMobile = () => { mobile = media.matches; };
    updateMobile();
    media.addEventListener('change', updateMobile);
    p.today = p.month = p.selected = dayKey();
    const cleanup = backdrop();
    const cleanupKeyboard = mobileKeyboard();
    let timer: ReturnType<typeof setTimeout>;
    function midnight() {
      clearTimeout(timer);
      p.today = dayKey();
      const next = new Date();
      next.setHours(24, 0, 0, 0);
      timer = setTimeout(midnight, Math.max(1, next.getTime() - Date.now()));
    }
    function visibility() {
      midnight();
      if (document.visibilityState === 'visible' && !p.data.demo) void timeAdjusterSetting();
    }
    midnight();
    document.addEventListener('visibilitychange', visibility);
    theme(document.documentElement.dataset.theme === 'dark');
    if (!p.data.demo) {
      void flightSetting();
      void timeAdjusterSetting();
    }
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
      media.removeEventListener('change', updateMobile);
      cleanup();
      cleanupKeyboard();
      p.dispose();
    };
  });
</script>

<svelte:window
  ontouchstart={menuSwipeStart}
  ontouchend={menuSwipeEnd}
  ontouchcancel={() => (menuSwipe = undefined)}
  onbeforeunload={(e) => {
    if (p.pending) {
      e.preventDefault();
      e.returnValue = true;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && menu) {
      menu = false;
      document.getElementById('menu-button')?.focus();
    }
  }}
/>
{#if menu}<button class="scrim" aria-label="Close navigation" onclick={() => (menu = false)}
  ></button>{/if}
<div class="app" id="app" inert={!hydrated}>
  <aside class={['sidebar', { open: menu }]} id="sidebar" inert={mobile && !menu}>
    <button class="brand brand-button" aria-label="Animate Leaf logo" onclick={(e) => animateLogo(e.currentTarget)}>
      <svg class="brand-icon" viewBox="0 0 48 48" aria-hidden="true">
        <path class="brand-leaf-left" d="M22.8 45C7.2 43.4 1.8 32.7 3.2 17.4 15.8 18.6 22.6 28 22.8 45Z" fill="#a0ebd5"></path>
        <path d="M22.8 45C22.5 22.1 28.1 5.3 44.1 2.2 46.7 23.1 39.9 42.6 22.8 45Z" fill="#70e1bf"></path>
      </svg><span class="brand-wordmark">leaf</span>
    </button>
    <p class="nav-label">WORKSPACE</p>
    <nav id="nav" aria-label="Main navigation">
      {#each keys as key}
        {#if (key !== 'admin' || user.admin) && (key !== 'flights' || flightEnabled)}
          {#if key in groups}<p class={['nav-label', { 'nav-section': key !== 'calendar' }]}>
              {groups[key as keyof typeof groups].toUpperCase()}
            </p>{/if}
          <button
            data-view={key}
            class={['nav-item', { active: p.view === key }]}
            aria-label={key === 'admin' ? 'Administration' : names[key]}
            aria-current={p.view === key ? 'page' : undefined}
            onclick={(e) => {
              glide(e.currentTarget);
              navigate(key);
            }}
          >
            {#if key === 'vehicle'}<svg
                class="nav-icon graphic-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9"></circle>
                <circle cx="12" cy="12" r="6"></circle>
                <circle cx="12" cy="12" r="1.5"></circle>
                <path d="M12 6v4.5M12 13.5V18M6 12h4.5M13.5 12H18"></path>
              </svg>{:else if key === 'loan'}<svg
                class="nav-icon graphic-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M3 11 12 3l9 8M5.5 9v11h13V9"></path>
              </svg>{:else if key === 'investments'}<svg
                class="nav-icon graphic-nav-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M3 17 9 11l4 3 8-8M16 6h5v5"></path>
              </svg>{:else if key === 'pet'}<svg
                class="nav-icon pet-nav-icon"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <ellipse cx="5" cy="9" rx="2.1" ry="3" transform="rotate(-25 5 9)"></ellipse><ellipse
                  cx="9.5"
                  cy="5.8"
                  rx="2.1"
                  ry="3"
                ></ellipse><ellipse cx="14.5" cy="5.8" rx="2.1" ry="3"></ellipse><ellipse
                  cx="19"
                  cy="9"
                  rx="2.1"
                  ry="3"
                  transform="rotate(25 19 9)"
                ></ellipse><path
                  d="M12 10.5c-2.2 0-3.1 1.8-4.5 3.2-1.1 1.1-2.1 2.2-2.1 3.8 0 2 1.5 3.1 3.3 3.1 1.3 0 2.2-.6 3.3-.6s2 .6 3.3.6c1.8 0 3.3-1.1 3.3-3.1 0-1.6-1-2.7-2.1-3.8-1.4-1.4-2.3-3.2-4.5-3.2Z"
                ></path>
              </svg>{:else}<span class="nav-icon" aria-hidden="true">{nav[key]}</span>{/if}{names[key]}
          </button>
        {/if}
      {/each}
    </nav>
    <div class="sidebar-bottom">
      <div class="account">
        <button
          class="profile-trigger"
          aria-label="Open account profile"
          onclick={() => navigate('profile')}
        >
          <span id="avatar" class="avatar">
            {#if user.picture}<img src={p.src(user.picture.id)} alt="" />{:else}{name[0]?.toUpperCase()}{/if}
          </span><span>
            <strong id="account-name">{name}</strong><small>Account</small>
          </span>
        </button>
        {#if !data.local || data.demo}<a
            id="logout"
            href={data.demo ? '/' : '/cdn-cgi/access/logout'}
            data-sveltekit-reload
            aria-label="Sign out"
          >
            ↗
          </a>{/if}
      </div>
    </div>
  </aside>
  {#if p.pending}<div class="sync-status" role="status">Saving changes…</div>{/if}
  <main
    class="main"
    style:--calendar-event={user.colors.event}
    style:--calendar-todo={user.colors.todo}
    style:--calendar-admin={user.colors.admin}
    style:--calendar-anniversary={user.colors.anniversary}
  >
    <div class="page-waves" aria-hidden="true"></div>
    <header class="topbar">
      <button
        class="mobile-menu"
        id="menu-button"
        aria-controls="sidebar"
        aria-label="Menu"
        aria-expanded={menu}
        onclick={() => (menu = !menu)}
      >
        ☰
      </button>
      <TodayTicker />
      <div class="top-right">
        <span class="today-label" id="today-label">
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
          <span class="theme-icon" aria-hidden="true">
            <svg class="theme-moon" viewBox="0 0 24 24">
              <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"></path>
            </svg><svg class="theme-sun" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="4"></circle><path
                d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42M6.35 17.65l-1.42 1.42"
              ></path>
            </svg>
          </span>
        </button>
        <button class="top-avatar" id="top-avatar" aria-label="Open profile" onclick={() => navigate('profile')}>
          {#if user.picture}<img src={p.src(user.picture.id)} alt="" />{:else}{name[0]?.toUpperCase()}{/if}
        </button>
      </div>
    </header>
    <div class="content">
      <div class={['heading', { 'has-list-count': showListCount }]}>
        <div class="heading-copy">
          <div class={['heading-title-row', { 'has-list-count': showListCount }]}>
            <h1 id="heading-title">{names[p.view]}</h1>
            {#if showListCount}
              <span id="list-count" class="count-pill">
                <Odometer value={count} />
                {recordList ? 'record' : p.view === 'shopping' ? 'list' : 'item'}{count === 1
                  ? ''
                  : 's'}
              </span>
            {/if}
          </div>
          {#if p.view !== 'loan' && p.view !== 'investments' && p.view !== 'flights'}<p id="heading-subtitle" class="muted">
              {p.view === 'calendar'
                ? 'Your plans, all in one place.'
                : p.view === 'admin'
                  ? 'Manage registration and account access.'
                  : p.view === 'budget'
                    ? 'A personal overview of what comes in and goes out.'
                    : p.view === 'profile'
                      ? 'Manage your account details.'
                      : 'Keep everything organised in one place.'}
            </p>{/if}
        </div>
        {#if p.view === 'calendar'}<OverviewStats openTasks={() => navigate('todo')} />{/if}
        {#if p.view === 'budget'}
          <div class="budget-actions" id="budget-heading-actions">
            <button
              type="button"
              class="primary"
              id="budget-add-transaction"
              aria-label="Add transaction"
              onclick={() => p.create('budget')}
            >
              + Add transaction
            </button>
            <button
              type="button"
              class="secondary"
              id="budget-add-card"
              aria-label="Add card"
              onclick={() => p.create('budget', null, undefined, true)}
            >
              + Add card
            </button>
          </div>
        {:else if p.view !== 'admin' && p.view !== 'profile' && p.view !== 'investments' && p.view !== 'flights'}
          <button
            class="primary magnetic"
            id="add-button"
            {@attach magnetic}
            aria-label={addLabel}
            onclick={add}
          >
            <span class="magnetic-label">+ {addLabel}</span>
          </button>
        {/if}
      </div>
      {#if p.data.spaceWarning}<div class="notice row wrap">
          {p.data.spaceWarning}<button onclick={() => navigate('profile')}>
            Free up space
          </button>{#if user.admin}<button onclick={() => navigate('admin')}>Change limit</button>{/if}
        </div>{/if}
      {#if p.failures.length}<div class="save-errors">
          {#each p.failures as failure}
            <div class="notice row wrap" role="alert">
              {failure.message}
              {#if failure.draft}<button
                  onclick={() => {
                    p.editor = failure.draft!;
                    p.failures = p.failures.filter((f) => f !== failure);
                  }}
                >
                  Review edit
                </button>{/if}
              <button
                class="push"
                aria-label="Dismiss failed change"
                onclick={() => (p.failures = p.failures.filter((f) => f !== failure))}
              >
                ×
              </button>
            </div>
          {/each}
        </div>{/if}
      {#if p.notice}<div class="notice row" role="alert">
          {p.notice}<button class="push" aria-label="Dismiss" onclick={() => (p.notice = '')}>
            ×
          </button>
        </div>{/if}
      <OverduePrompt />
      {#key p.view}
        {#if p.view === 'calendar'}<div id="overview"><Calendar /></div>
        {:else if p.view === 'profile'}<Profile {flightEnabled} {flightSettingLoaded} {flightSettingBusy} {flightSettingError} {flightSetting}
          timeAdjusterEnabled={p.timeAdjusterEnabled} {timeAdjusterSettingLoaded} {timeAdjusterSettingBusy} {timeAdjusterSettingError} {timeAdjusterSetting} />
        {:else if p.view === 'investments'}<Investments />
        {:else if p.view === 'flights'}<Flights />
        {:else if p.view === 'admin'}
          {#if p.data.admin}<section
              id="admin-view"
              class="admin-view"
              aria-live="polite"
              {@attach feed}
            >
              <Admin admin={p.data.admin} />
            </section>{/if}
        {:else}
          <section id="list-view" class={['list-view', { 'has-list-count': showListCount }]} {@attach feed}>
            <div id="list-items">
              {#if recordList}<Records />
              {:else if p.view === 'budget'}<Budget />
              {:else if p.view === 'loan'}<Loans />
              {:else}<Lists />{/if}
            </div>
          </section>
        {/if}
      {/key}
      <LoanSync />
      {#if p.shoppingOpen}<ShoppingDialog />{/if}
      {#if p.editor}<Editor editor={p.editor} />{/if}
    </div>
  </main>
</div>

<style>
  .sync-status,
  .save-errors {
    position: fixed;
    z-index: 20;
    bottom: 16px;
    right: 16px;
    max-width: min(460px, calc(100vw - 32px));
    box-shadow: 0 6px 24px #0002;
    border-radius: 10px;
  }
  .sync-status {
    pointer-events: none;
    padding: 9px 14px;
    background: var(--soft);
    color: inherit;
    border: 1px solid var(--line);
    font-size: 12px;
    animation: show 140ms 200ms backwards;
  }
  .save-errors {
    max-height: 40vh;
    overflow: auto;
    overflow-wrap: anywhere;
  }
  .save-errors .notice {
    margin: 0;
  }
  @keyframes show {
    from {
      opacity: 0;
    }
  }
</style>
