<script lang="ts">
  import { tick } from 'svelte';
  import { planner } from './planner.svelte';
  import { blank, type Item } from './model';
  import Odometer from './Odometer.svelte';
  import Hold from './Hold.svelte';

  let { name, entries }: { name: string; entries: Item[] } = $props();
  const p = planner();
  let adding = $state(false);
  let addingCategory = $state(false);
  let title = $state('');
  let quantity = $state('');
  let category = $state('');
  let categoryName = $state('');
  let message = $state('');
  let itemInput = $state<HTMLInputElement>();
  let categoryInput = $state<HTMLInputElement>();
  let addItemButton = $state<HTMLButtonElement>();
  const rows = $derived(entries.filter((e) => !e.details.entity_type));
  const categories = $derived(
    [...new Set(entries.flatMap((e) =>
      e.details.entity_type === 'category' ? [e.title] : e.details.category ? [e.details.category] : []
    ))].sort((a, b) => a.localeCompare(b))
  );
  const valid = (value: string, limit: number) =>
    !value.includes('\0') && new TextEncoder().encode(value).length <= limit;

  async function openItem(selected = '') {
    category = selected;
    adding = true;
    message = '';
    await tick();
    itemInput?.focus();
  }
  async function openCategory() {
    addingCategory = true;
    message = '';
    await tick();
    categoryInput?.focus();
  }
  async function closeItem() {
    adding = false;
    message = '';
    await tick();
    addItemButton?.focus();
  }
  async function addItem(event: SubmitEvent) {
    event.preventDefault();
    const itemTitle = title.trim(), amount = quantity.trim();
    if (!itemTitle || !valid(itemTitle, 200) || !valid(amount, 500)) {
      message = 'Enter an item name of at most 200 bytes and a quantity of at most 500 bytes.';
      return;
    }
    try {
      await p.send({
        op: 'save',
        item: { ...blank('shopping'), title: itemTitle, details: {
          list: name, quantity: amount, ...(category ? { category } : {})
        } },
        keep: []
      });
      title = '';
      quantity = '';
      message = '';
      await tick();
      itemInput?.focus();
    } catch (error) {
      message = (error as Error).message;
    }
  }
  async function addCategory(event: SubmitEvent) {
    event.preventDefault();
    const value = categoryName.trim();
    if (!value || !valid(value, 200)) {
      message = 'Enter a category name of at most 200 bytes.';
      return;
    }
    if (categories.includes(value)) {
      message = 'This category already exists in this list.';
      return;
    }
    try {
      await p.send({
        op: 'save',
        item: { ...blank('shopping'), title: value, details: { entity_type: 'category', list: name } },
        keep: []
      });
      categoryName = '';
      addingCategory = false;
      await openItem(value);
    } catch (error) {
      message = (error as Error).message;
    }
  }
</script>

<section class="shopping-board">
  <div class="shopping-board-header">
    <div>
      <h3>{name}</h3>
      <p><Odometer value={rows.filter((item) => !item.completed).length} /> left to pick up</p>
    </div>
    <div class="shopping-actions">
      <button type="button" class="shopping-add" onclick={openCategory}>+ Add category</button>
    </div>
  </div>
  {#snippet itemRow(item: Item)}
    <li class={['shopping-line', { crossed: item.completed }]}>
      <button type="button" class="shopping-toggle" data-toggle={item.id}
        aria-label={(item.completed ? 'Uncheck ' : 'Cross off ') + item.title}
        aria-pressed={item.completed} disabled={p.busy}
        onclick={(e) => p.toggle(item, e.currentTarget, e.detail === 0)}>
        {item.completed ? '✓' : ''}
      </button>
      <button type="button" class="shopping-edit" aria-label={'View ' + item.title} onclick={() => p.edit(item)}>
        <span class="shopping-name">{item.title}</span>
        {#if item.details.quantity}<small>{item.details.quantity}</small>{/if}
      </button>
    </li>
  {/snippet}
  <ul class="shopping-items">
    {#each rows.filter((item) => !item.details.category) as item (item.id)}
      {@render itemRow(item)}
    {/each}
  </ul>
  {#each categories as group (group)}
    <div class="shopping-category">
      <h4>{group}</h4>
      <button type="button" class="shopping-add" aria-label={'Add item to ' + group} onclick={() => openItem(group)}>+</button>
    </div>
    <ul class="shopping-items">
      {#each rows.filter((item) => item.details.category === group) as item (item.id)}
        {@render itemRow(item)}
      {/each}
    </ul>
  {/each}
  {#if !adding}
    <button type="button" class="shopping-add shopping-add-item" bind:this={addItemButton} aria-label={'Add item to ' + name} onclick={() => openItem()}>+</button>
  {/if}
  {#if addingCategory}
    <form class="shopping-inline" onsubmit={addCategory}>
      <label>Category name<input bind:this={categoryInput} bind:value={categoryName} maxlength="200" required /></label>
      <div class="shopping-inline-actions">
        <button type="submit" class="shopping-add" disabled={p.busy}>Add category</button>
        <button type="button" class="shopping-clear" onclick={() => { addingCategory = false; message = ''; }}>Cancel</button>
      </div>
    </form>
  {/if}
  {#if adding}
    <form class="shopping-inline" onsubmit={addItem}>
      <div class="shopping-inline-fields">
        <label>Item<input bind:this={itemInput} bind:value={title} maxlength="200" required /></label>
        <label>Quantity<input bind:value={quantity} maxlength="500" /></label>
        <label>Category<select bind:value={category}>
          <option value="">Uncategorized</option>
          {#each categories as group}<option value={group}>{group}</option>{/each}
        </select></label>
      </div>
      <div class="shopping-inline-actions">
        <button type="submit" class="shopping-add" disabled={p.busy}>Add item</button>
        <button type="button" class="shopping-clear" onclick={closeItem}>Done</button>
      </div>
    </form>
  {/if}
  {#if message}<p role="alert" class="error">{message}</p>{/if}
  <div class="shopping-board-footer">
    <Hold
      label={rows.length ? 'delete all' : 'delete list'}
      class="shopping-clear"
      disabled={p.busy}
      confirmation={'Delete "' + name + '" and its ' + rows.length + ' items? This cannot be undone.'}
      ariaLabel={'Hold to delete ' + name + ' and its items, or activate for a confirmation prompt'}
      action={() => p.act({ op: 'clear', list: name, ids: entries.map((e) => e.id) })}
    />
  </div>
</section>
