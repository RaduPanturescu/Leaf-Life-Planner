<script lang="ts">
  import Odometer from './Odometer.svelte';
  import { planner } from './planner.svelte';
  import { todoGroups, formatDate } from './domain';
  import { displayName } from './fields';
  import Entry from './Entry.svelte';
  import Shopping from './Shopping.svelte';
  const p = planner();
  const items = $derived(p.data.items.filter((i) => i.kind === p.view));
  const groups = $derived(todoGroups(items, p.today));
  const completed = $derived(items.filter((i) => i.completed));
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
    <div class="birthday-grid">
      {#each items as item (item.id)}
        {const name = $derived(displayName(item))}
        {const date = $derived(
          item.date ? formatDate(item.date, { day: 'numeric', month: 'long' }) : 'Birthday not set'
        )}
        <button
          type="button"
          class="birthday-person"
          data-item-id={item.id}
          aria-label={name + ', ' + date + '. View birthday details'}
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
{:else}
  {#each items as item (item.id)}<Entry {item} />{:else}<p class="empty">No items yet.</p>{/each}
{/if}
