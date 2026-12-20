<script lang="ts">
  import Odometer from '$lib/Odometer.svelte';
  import { planner } from './planner.svelte';
  import { todoGroups, formatDate, shift } from './domain';
  import Entry from './Entry.svelte';
  import Hold from './Hold.svelte';
  const p = planner();
  let items = $derived(p.data.items.filter((i) => i.kind === p.view));
  let lists = $derived([...new Set(items.map((i) => i.details.list?.trim() || 'Shopping list'))]);
  let completed = $derived(items.filter((i) => i.completed));
</script>

{#if p.view === 'todo'}
  <div>
    {#each todoGroups(items, p.today) as g (g.label)}
      <section class="todo-group">
        <h2 class="todo-group-title">{g.label}</h2>
        {#each g.items as item (item.id)}<Entry {item} />{:else}<p class="todo-empty">
            Nothing due {g.label.toLowerCase()}.
          </p>{/each}
      </section>
    {/each}
    {#if !items.some((i) => i.date && i.date >= shift(p.today, 1) && !i.completed)}<p
        class="todo-no-future"
      >
        No other to-dos.
      </p>{/if}
    {#if completed.length}<details class="todo-completed todo-group">
        <summary>
          Completed (<Odometer value={completed.length} />)
        </summary>{#each completed as item}<Entry {item} />{/each}
      </details>{/if}
  </div>
{:else if p.view === 'shopping'}
  <div class="shopping-boards">
    {#each lists.map( (list) => ({ list, group: items.filter((i) => (i.details.list?.trim() || 'Shopping list') === list) }) ) as { list, group }}
      <section class="shopping-board">
        <div class="shopping-board-header">
          <div>
            <h3>{list}</h3>
            <small><Odometer value={group.filter((i) => !i.completed).length} /> left to pick up</small>
          </div>
          <div class="shopping-actions">
            <button
              class="shopping-add"
              onclick={() =>
                p.create('shopping', null, undefined, false, list === 'Shopping list' ? '' : list)}
            >
              + Add item
            </button>
            <Hold
              label="delete all"
              action={() => p.act({ op: 'clear', list, ids: group.map((i) => i.id) })}
            />
          </div>
        </div>
        {#each group as item (item.id)}<Entry {item} />{/each}
      </section>
    {/each}
  </div>
{:else if p.view === 'anniversary'}
  <div class="birthday-grid">
    {#each items as item (item.id)}
      <button class="birthday-person" onclick={() => p.edit(item)}>
        <span class="birthday-avatar">
          {#if item.files[0]}<img src={p.src(item.files[0].id)} alt="" loading="lazy" />{:else}<span>
              {(item.details.person || item.title)[0]}
            </span>{/if}
        </span>
        <strong>{item.details.person || item.title}</strong><span class="birthday-date">
          {item.date ? formatDate(item.date, { day: 'numeric', month: 'long' }) : ''}
        </span>
      </button>
    {/each}
  </div>
{:else if items.length}
  <section class="panel">
    {#each items as item (item.id)}<Entry {item} />{/each}
  </section>
{/if}
{#if !items.length && p.view !== 'todo'}<div class="panel empty">
    No entries yet. Select Add new to get started.
  </div>{/if}
