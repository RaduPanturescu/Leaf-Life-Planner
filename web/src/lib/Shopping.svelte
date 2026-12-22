<script lang="ts">
  import type { Item } from './model';
  import { listName } from './shopping';
  import ShoppingBoard from './ShoppingBoard.svelte';
  let { items }: { items: Item[] } = $props();
  const groups = $derived.by(() => {
    const map = new Map<string, Item[]>();
    for (const entry of items) {
      const name = listName(entry);
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(entry);
    }
    return Array.from(map, ([name, entries]) => ({ name, entries }));
  });
</script>

{#if groups.length}
  <div class="shopping-boards">
    {#each groups as { name, entries } (name)}
      <ShoppingBoard {name} {entries} />
    {/each}
  </div>
{:else}
  <p class="empty">Your shopping list is empty.</p>
{/if}
