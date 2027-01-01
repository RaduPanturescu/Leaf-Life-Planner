<script lang="ts">
  import { onMount } from 'svelte';
  import Odometer from './Odometer.svelte';
  import { planner } from './planner.svelte';
  import { todoGroups, formatDate, birthdayDate, birthdayOrder } from './domain';
  import { displayName } from './fields';
  import Entry from './Entry.svelte';
  import Shopping from './Shopping.svelte';
  import BirthdayLink from './BirthdayLink.svelte';
  import type { Item } from './model';
  import { listName } from './shopping';
  import { matchesListSearch } from './list-search';
  const p = planner();
  const items = $derived(p.data.items.filter((i) => i.kind === p.view));
  const matching = $derived(items.filter((item) => matchesListSearch(item, query)));
  const groups = $derived(todoGroups(items, p.today).map((group) => ({
    ...group, items: group.items.filter((item) => matchesListSearch(item, query))
  })));
  const completed = $derived(matching.filter((i) => i.completed));
  const birthdays = $derived(birthdayOrder(p.view === 'anniversary' ? items : [], p.today));
  const shoppingGroups = $derived.by(() => {
    const map = new Map<string, Item[]>();
    for (const item of items) {
      const name = listName(item);
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(item);
    }
    return Array.from(map, ([name, entries]) => ({ name, entries }));
  });
  let search = $state('');
  const query = $derived(search.trim().toLocaleLowerCase());
  const matchingLists = $derived(shoppingGroups.filter(({ name, entries }) =>
    !query || name.toLocaleLowerCase().includes(query) ||
      entries.some((item) => item.details.entity_type !== 'list' &&
        [item.title, item.notes, item.details.category, item.details.quantity]
          .some((value) => value?.toLocaleLowerCase().includes(query)))
  ));
  let birthdayGrid = $state<HTMLDivElement>();
  let birthdayLinkEnabled = $state(true);
  const birthdayLinkPreference = 'leaf-birthday-link';

  onMount(() => {
    if (p.view !== 'anniversary') return;
    try {
      birthdayLinkEnabled = localStorage.getItem(birthdayLinkPreference) !== 'off';
    } catch {
      p.notice = 'Your birthday link preference could not be loaded.';
    }
  });

  function toggleBirthdayLink() {
    birthdayLinkEnabled = !birthdayLinkEnabled;
    try {
      localStorage.setItem(birthdayLinkPreference, birthdayLinkEnabled ? 'on' : 'off');
    } catch {
      p.notice = 'Your birthday link preference could not be saved.';
    }
  }
</script>

{#if p.view === 'todo'}
  <label class="list-search">Search tasks <input type="search" bind:value={search} placeholder="Search tasks" /></label>
  {#if query && !matching.length}<p class="empty" role="status">No matching tasks.</p>{/if}
  {#each groups as group (group.label)}
    <section class="todo-group">
      <h3 class="todo-group-title">{group.label}</h3>
      {#each group.items as item (item.id)}<Entry {item} />{:else}
        {#if !query}<p class="todo-empty">Nothing due {group.label.toLowerCase()}.</p>{/if}
      {/each}
    </section>
    {#if !query && group.label === 'Today' && !groups.some((g) => g.label === 'Tomorrow')}
      <p class="todo-no-future">No other to-dos.</p>
    {/if}
  {/each}
  {#if completed.length}
    <details class="todo-group todo-completed" open={!!query || p.completedExpanded}>
      <summary class="todo-group-title"
        onclick={(e) => {
          if (!query) {
            e.preventDefault();
            p.completedExpanded = !(e.currentTarget.parentElement as HTMLDetailsElement).open;
          }
        }}>Completed (<Odometer value={completed.length} />)</summary>
      {#each completed as item (item.id)}<Entry {item} />{/each}
    </details>
  {/if}
{:else if p.view === 'shopping'}
  <label class="list-search">Search shopping lists <input type="search" bind:value={search} placeholder="Search shopping lists" /></label>
  {#if matchingLists.length}
    <div class="shopping-boards">
      {#each matchingLists as { name, entries } (name)}
        <Shopping {name} {entries} />
      {/each}
    </div>
  {:else if query}
    <p class="empty" role="status">No matching shopping lists.</p>
  {:else}
    <p class="empty">Your shopping list is empty.</p>
  {/if}
{:else if p.view === 'anniversary'}
  <label class="list-search">Search birthdays <input type="search" bind:value={search} placeholder="Search birthdays" /></label>
  {#if query && !matching.length}
    <p class="empty" role="status">No matching birthdays.</p>
  {:else if items.length}
    <div class="birthday-grid" bind:this={birthdayGrid}>
      {#if !query && birthdayLinkEnabled && birthdayGrid && birthdays.previous && birthdays.next}
        {#key birthdays.previous.id + ':' + birthdays.next.id + ':' + birthdays.markerIndex}
          <BirthdayLink grid={birthdayGrid} from={birthdays.previous.id} to={birthdays.next.id} />
        {/key}
      {/if}
      {#each birthdays.items.filter((item) => matchesListSearch(item, query)) as item (item.id)}
        {const name = $derived(displayName(item))}
        {const date = $derived(
          item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && birthdayDate(item.date.slice(5, 7), item.date.slice(8))
            ? formatDate(item.date, { day: 'numeric', month: 'long' })
            : 'Birthday not set'
        )}
        <button
          type="button"
          class={['birthday-person', { 'is-next': item.id === birthdays.next?.id }]}
          data-item-id={item.id}
          data-next-birthday={item.id === birthdays.next?.id ? 'true' : undefined}
          aria-label={(item.id === birthdays.next?.id
            ? (birthdays.nextDate === p.today ? 'Today: ' : 'Next birthday: ')
            : '') + name + ', ' + date + (birthdays.wraps && item.id === birthdays.next?.id ? ' (next year)' : '') + '. View birthday details'}
          onclick={() => p.edit(item)}
        >
          <span class="birthday-avatar">
            {#if item.files[0]}<img
                src={p.src(item.files[0].id)}
                alt=""
                loading="lazy"
              />{:else}{name[0]?.toUpperCase()}{/if}
          </span>
          <strong>{name}</strong><span class="birthday-date">{date}</span>
        </button>
      {/each}
    </div>
  {:else}
    <p class="empty">Add someone to remember their birthday.</p>
  {/if}
  <div class="birthday-link-controls">
    <button
      type="button"
      class="birthday-link-toggle"
      aria-pressed={birthdayLinkEnabled}
      onclick={toggleBirthdayLink}
    >Birthday link <span aria-hidden="true">{birthdayLinkEnabled ? 'On' : 'Off'}</span></button>
  </div>
{:else if p.view === 'medication'}
  <label class="list-search">Search medication <input type="search" bind:value={search} placeholder="Search medication" /></label>
  <div class="medication-list">
    {#each matching as item (item.id)}<Entry {item} />{:else}
      <p class="empty" role={query ? 'status' : undefined}>{query ? 'No matching medication.' : 'No items yet.'}</p>
    {/each}
  </div>
{:else}
  {#each items as item (item.id)}<Entry {item} />{:else}<p class="empty">No items yet.</p>{/each}
{/if}
