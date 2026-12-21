<script lang="ts">
  import { planner } from './planner.svelte';
  import { listName } from './shopping';
  import type { Item } from './model';
  import Odometer from './Odometer.svelte';
  import Hold from './Hold.svelte';
  let { items }: { items: Item[] } = $props();
  const p = planner();
  /** The empty list marker participates in deletion but never appears as an item. */
  const groups = $derived.by(() => {
    const map = new Map<string, Item[]>();
    for (const entry of items) {
      const name = listName(entry);
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(entry);
    }
    return Array.from(map, ([name, entries]) => ({
      name,
      entries,
      rows: entries.filter((e) => e.details.entity_type !== 'list')
    }));
  });
</script>

{#if groups.length}
  <div class="shopping-boards">
    {#each groups as { name, entries, rows } (name)}
      <section class="shopping-board">
        <div class="shopping-board-header">
          <div>
            <h3>{name}</h3>
            <p><Odometer value={rows.filter((item) => !item.completed).length} /> left to pick up</p>
          </div>
          <div class="shopping-actions">
            <button
              type="button"
              class="shopping-add"
              onclick={() =>
                p.create('shopping', null, undefined, false, name === 'Shopping list' ? '' : name)}
            >
              + Add item
            </button>
            <Hold
              label={rows.length ? 'delete all' : 'delete list'}
              class="shopping-clear"
              disabled={p.busy}
              confirmation={'Delete "' +
                name +
                '" and its ' +
                rows.length +
                ' items? This cannot be undone.'}
              ariaLabel={'Hold to delete ' +
                name +
                ' and its items, or activate for a confirmation prompt'}
              action={() => p.act({ op: 'clear', list: name, ids: entries.map((e) => e.id) })}
            />
          </div>
        </div>
        <ul class="shopping-items">
          {#each rows as item (item.id)}
            <li class={['shopping-line', { crossed: item.completed }]}>
              <button
                type="button"
                class="shopping-toggle"
                data-toggle={item.id}
                aria-label={(item.completed ? 'Uncheck ' : 'Cross off ') + item.title}
                aria-pressed={item.completed}
                disabled={p.busy}
                onclick={(e) => p.toggle(item, e.currentTarget, e.detail === 0)}
              >
                {item.completed ? '✓' : ''}
              </button>
              <button
                type="button"
                class="shopping-edit"
                aria-label={'View ' + item.title}
                onclick={() => p.edit(item)}
              >
                <span class="shopping-name">{item.title}</span>
                {#if item.details.quantity}<small>{item.details.quantity}</small>{/if}
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
{:else}
  <p class="empty">Your shopping list is empty.</p>
{/if}
