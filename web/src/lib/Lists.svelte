<script lang="ts">
  import { onMount } from 'svelte';
  import Odometer from './Odometer.svelte';
  import { planner } from './planner.svelte';
  import { todoGroups, formatDate, birthdayDate, birthdayOrder } from './domain';
  import { displayName } from './fields';
  import Entry from './Entry.svelte';
  import Shopping from './Shopping.svelte';
  import BirthdayLink from './BirthdayLink.svelte';
  const p = planner();
  const items = $derived(p.data.items.filter((i) => i.kind === p.view));
  const groups = $derived(todoGroups(items, p.today));
  const completed = $derived(items.filter((i) => i.completed));
  const birthdays = $derived(birthdayOrder(p.view === 'anniversary' ? items : [], p.today));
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
  {#each groups as group (group.label)}
    <section class="todo-group">
      <h3 class="todo-group-title">{group.label}</h3>
      {#each group.items as item (item.id)}<Entry {item} />{:else}
        <p class="todo-empty">Nothing due {group.label.toLowerCase()}.</p>
      {/each}
    </section>
    {#if group.label === 'Today' && !groups.some((g) => g.label === 'Tomorrow')}
      <p class="todo-no-future">No other to-dos.</p>
    {/if}
  {/each}
  {#if completed.length}
    <details class="todo-group todo-completed" bind:open={p.completedExpanded}>
      <summary class="todo-group-title">Completed (<Odometer value={completed.length} />)</summary>
      {#each completed as item (item.id)}<Entry {item} />{/each}
    </details>
  {/if}
{:else if p.view === 'shopping'}
  <Shopping {items} />
{:else if p.view === 'anniversary'}
  {#if items.length}
    <div class="birthday-grid" bind:this={birthdayGrid}>
      {#if birthdayLinkEnabled && birthdayGrid && birthdays.previous && birthdays.next}
        {#key birthdays.previous.id + ':' + birthdays.next.id + ':' + birthdays.markerIndex}
          <BirthdayLink grid={birthdayGrid} from={birthdays.previous.id} to={birthdays.next.id} />
        {/key}
      {/if}
      {#each birthdays.items as item (item.id)}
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
{:else}
  {#each items as item (item.id)}<Entry {item} />{:else}<p class="empty">No items yet.</p>{/each}
{/if}
