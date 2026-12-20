<script lang="ts">
  import { setContext, onMount, untrack } from 'svelte';
  import { fly } from 'svelte/transition';
  import {
    CalendarDays,
    ListChecks,
    ShoppingBasket,
    Cake,
    Files,
    Car,
    Pill,
    PawPrint,
    Wallet,
    Landmark,
    Shield,
    Menu,
    Plus,
    Sun,
    Moon,
    LogOut,
    ChevronRight,
    X
  } from '@lucide/svelte';
  import { labels, type View, type Snapshot } from '$lib/model';
  import { Planner } from '$lib/planner.svelte';
  import { dayKey, formatDate } from '$lib/domain';
  import Calendar from '$lib/Calendar.svelte';
  import Lists from '$lib/Lists.svelte';
  import Records from '$lib/Records.svelte';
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
    calendar: CalendarDays,
    todo: ListChecks,
    shopping: ShoppingBasket,
    anniversary: Cake,
    document: Files,
    vehicle: Car,
    medication: Pill,
    pet: PawPrint,
    budget: Wallet,
    loan: Landmark,
    admin: Shield
  };
  const names = { ...labels, calendar: 'Overview', profile: 'My account', admin: 'Administration' };
  const groups = {
    calendar: 'Workspace',
    document: 'Life admin',
    budget: 'Your finances',
    admin: 'Settings'
  };
  const keys = Object.keys(nav) as (keyof typeof nav)[];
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
    document.documentElement.dataset.theme = value ? 'dark' : 'light';
  }
  onMount(() => {
    p.today = p.month = p.selected = dayKey();
    const timer = setInterval(() => (p.today = dayKey()), 60000);
    const saved = localStorage.getItem('daymark-theme');
    theme(saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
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
<aside class={{ open: menu }}>
  <div class="brand"><img src="/icon.svg" width="36" alt="" />leaf</div>
  <nav>
    {#each keys.map((key) => ({ key, Icon: nav[key] })) as { key, Icon }}
      {#if key !== 'admin' || user.admin}
        {#if key in groups}<p class="eyebrow">{groups[key as keyof typeof groups]}</p>{/if}
        <button aria-current={p.view === key ? 'page' : undefined} onclick={() => navigate(key)}>
          <Icon size={18} />{names[key]}
        </button>
      {/if}
    {/each}
  </nav>
  <div class="account">
    <button class="person" onclick={() => navigate('profile')}>
      <span class="avatar">{name[0]?.toUpperCase()}</span><span>{name}</span><ChevronRight size={15} />
    </button>
    {#if !data.local}<a href="/cdn-cgi/access/logout" data-sveltekit-reload aria-label="Sign out">
        <LogOut size={18} />
      </a>{/if}
  </div>
</aside>
<main
  style:--event={user.colors.event}
  style:--todo={user.colors.todo}
  style:--admin={user.colors.admin}
>
  <header class="row">
    <button class="mobile icon" aria-label="Menu" aria-expanded={menu} onclick={() => (menu = !menu)}>
      <Menu />
    </button>
    <span class="muted">{formatDate(p.today, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
    <button
      class="icon push"
      aria-label={dark ? 'Light mode' : 'Dark mode'}
      onclick={() => {
        theme(!dark);
        localStorage.setItem('daymark-theme', dark ? 'dark' : 'light');
      }}
    >
      {#if dark}<Sun />{:else}<Moon />{/if}
    </button>
  </header>
  {#if data.demo}<p class="notice">Preview only · Changes disappear on reload</p>{/if}
  <div class="row heading">
    <h1>{names[p.view]}</h1>
    {#if p.view !== 'admin' && p.view !== 'profile'}
      <button
        class="primary push"
        id="new"
        onclick={() =>
          p.create(
            p.view === 'calendar' || p.view === 'admin' || p.view === 'profile' ? 'event' : p.view
          )}
      >
        <Plus size={18} />{p.view === 'budget' ? 'Transaction' : 'Add new'}
      </button>
    {/if}
  </div>
  {#if p.data.spaceWarning}<div class="notice row wrap">
      {p.data.spaceWarning}<button onclick={() => navigate('profile')}>
        Free up space
      </button>{#if user.admin}<button onclick={() => navigate('admin')}>Change limit</button>{/if}
    </div>{/if}
  {#if p.notice}<div class="notice row" role="alert">
      {p.notice}<button class="push" aria-label="Dismiss" onclick={() => (p.notice = '')}>
        <X size={16} />
      </button>
    </div>{/if}
  {#key p.view}
    <div
      in:fly={{
        y: 5,
        duration:
          typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 0
            : 150
      }}
    >
      {#if p.view === 'calendar'}<Calendar />
      {:else if p.view === 'profile'}<Profile />
      {:else if p.view === 'admin' && p.data.admin}<Admin admin={p.data.admin} />
      {:else if p.view === 'vehicle' || p.view === 'pet' || p.view === 'document'}<Records />
      {:else if p.view === 'budget'}<Budget />
      {:else}<Lists />{/if}
    </div>
  {/key}
  {#if p.editor}<Editor editor={p.editor} />{/if}
</main>
