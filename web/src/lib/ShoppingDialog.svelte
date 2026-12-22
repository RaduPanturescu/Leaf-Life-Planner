<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { planner } from './planner.svelte';
  import { animateFromOrigin } from './motion';
  import { listName } from './shopping';
  const p = planner();
  let dialog: HTMLDialogElement;
  let name = $state('');
  let rows = $state([{ title: '', quantity: '', category: '' }]);
  let busy = $state(false);
  let uncertain = $state(false);
  let message = $state('');
  const valid = (value: string, n: number) =>
    !value.includes('\0') && new TextEncoder().encode(value).length <= n;
  onMount(() => {
    const origin = document.activeElement;
    dialog.showModal();
    animateFromOrigin(dialog, origin);
  });
  function close() {
    dialog.close();
    p.shoppingOpen = false;
  }
  async function add() {
    rows.push({ title: '', quantity: '', category: '' });
    await tick();
    dialog.querySelector<HTMLInputElement>('.shopping-list-row:last-child input')?.focus();
  }
  /** One atomic request avoids partial shopping lists. A lost reply still needs reconciliation. */
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || uncertain) return;
    if (p.busy || p.pending) {
      message = 'Wait for the previous changes to finish saving.';
      return;
    }
    const list = name.trim();
    const trimmed = rows.map(({ title, quantity, category }) => ({
      title: title.trim(),
      quantity: quantity.trim(),
      category: category.trim()
    }));
    if (!list || !valid(list, 500)) {
      message = 'Enter a shopping list name of at most 500 bytes.';
      return;
    }
    if (p.data.items.some((i) => i.kind === 'shopping' && listName(i) === list)) {
      message = 'A shopping list with this name already exists. Choose a different name.';
      return;
    }
    if (
      trimmed.some(
        ({ title, quantity, category }) =>
          (!title && (quantity || category)) ||
          !valid(title, 200) || !valid(quantity, 500) || !valid(category, 200)
      )
    ) {
      message =
        'Enter an item name of at most 200 bytes for each row, a quantity of at most 500 bytes, and a category of at most 200 bytes.';
      return;
    }
    message = '';
    busy = true;
    try {
      await p.send({ op: 'shopping', list, rows: trimmed.filter((row) => row.title) });
      close();
    } catch (error) {
      const status = (error as { status?: number }).status;
      uncertain = !status || status >= 500;
      message = uncertain
        ? 'Could not confirm whether the list was saved. Copy your entries, close this dialog and refresh before trying again.'
        : (error as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="shopping-list-dialog"
  aria-labelledby="shopping-list-dialog-title"
  data-busy={busy ? '' : undefined}
  oncancel={(e) => {
    if (busy) e.preventDefault();
    else p.shoppingOpen = false;
  }}
>
  <form onsubmit={submit}>
    <h2 id="shopping-list-dialog-title">New shopping list</h2>
    <fieldset class="shopping-list-fields" disabled={busy}>
      <label>
        Shopping list name<input required maxlength="500" bind:value={name} readonly={uncertain} />
      </label>
      <p class="shopping-list-hint">Items are optional, add them now or later.</p>
      <div class="shopping-list-rows">
        {#each rows as row, index (row)}
          <div class="shopping-list-row">
            <label>Item<input maxlength="200" bind:value={row.title} readonly={uncertain} /></label>
            <label>
              Quantity<input maxlength="500" bind:value={row.quantity} readonly={uncertain} />
            </label>
            <label>
              Category (optional)<input maxlength="200" bind:value={row.category} readonly={uncertain} />
            </label>
            <button
              type="button"
              class="shopping-row-remove"
              disabled={uncertain}
              aria-label="Remove item row"
              onclick={() => rows.splice(index, 1)}
            >
              Remove
            </button>
          </div>
        {/each}
      </div>
      <button
        type="button"
        class="shopping-row-add"
        disabled={uncertain || rows.length >= 1000}
        onclick={add}
      >
        + Add item
      </button>
    </fieldset>
    {#if message}<p role="alert" class="error">{message}</p>{/if}
    <div class="dialog-actions">
      <span></span>
      <button type="button" class="secondary" disabled={busy} onclick={close}>Cancel</button>
      <button type="submit" class="primary" disabled={busy || uncertain}>
        {busy ? 'Saving…' : 'Save list'}
      </button>
    </div>
  </form>
</dialog>
