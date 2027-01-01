<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Item } from './model';
  import { planner } from './planner.svelte';

  let { item }: { item: Item } = $props();
  const p = planner();
  let dialog: HTMLDialogElement;
  let amount = $state(untrack(() => item.details.amount ?? ''));
  let date = $state(untrack(() => item.date ?? p.today));
  let message = $state('');
  let saving = $state(false);
  onMount(() => dialog.showModal());

  async function submit() {
    if (saving) return;
    saving = true;
    message = '';
    try {
      await p.send({
        op: 'card_repayment_edit',
        id: item.id,
        version: item.updated_at,
        amount: amount.replace(',', '.'),
        date
      });
      p.budgetMonth = date;
      p.editor = null;
    } catch (e) {
      message =
        e instanceof TypeError
          ? 'Connection lost. Reload and check the card before retrying.'
          : (e as Error).message;
    } finally {
      saving = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="budget-dialog"
  aria-labelledby="repayment-edit-title"
  oncancel={(e) => {
    if (saving) e.preventDefault();
    else p.editor = null;
  }}
  onclose={() => {
    if (!saving) p.editor = null;
  }}
>
  <h2 id="repayment-edit-title">Edit debt repayment</h2>
  {#if message}<p class="budget-error" role="alert">{message}</p>{/if}
  <form
    onsubmit={(e) => {
      e.preventDefault();
      void submit();
    }}
  >
    <fieldset class="budget-editor-fieldset" disabled={saving}>
      <label>
        Amount (€)<input
          name="amount"
          type="text"
          inputmode="decimal"
          pattern={'[0-9]{1,10}([.,][0-9]{1,2})?'}
          title="Enter an amount with up to two decimal places."
          bind:value={amount}
          required
        />
      </label>
      <label>Date<input name="date" type="date" bind:value={date} required /></label>
      <div class="budget-dialog-actions">
        <button type="button" class="budget-button" onclick={() => (p.editor = null)}>Cancel</button>
        <button type="submit" class="budget-button budget-primary">Save</button>
      </div>
    </fieldset>
  </form>
</dialog>
