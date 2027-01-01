<script lang="ts">
  import type { Item } from './model';
  import ShoppingBoard from './ShoppingBoard.svelte';

  let { name, entries }: { name: string; entries: Item[] } = $props();
</script>

<ShoppingBoard {name} {entries} />
