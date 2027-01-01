<script lang="ts">
  import { onMount } from 'svelte';
  import { cents, euro } from './domain';
  import type { Item } from './model';
  import type { CardAction } from './credit';
  import { planner } from './planner.svelte';

  let { card, close }: { card: Item; close: () => void } = $props();
  const p = planner();
  let dialog: HTMLDialogElement;
  let action = $state<CardAction>();
  let message = $state('');
  let saving = $state(false);
  let amount = $state('');
  onMount(() => dialog.showModal());

  async function submit(form: HTMLFormElement) {
    if (!action || saving) return;
    const data = new FormData(form);
    saving = true;
    message = '';
    try {
      await p.send({
        op: 'card_action',
        id: card.id,
        version: card.updated_at,
        action,
        amount: String(data.get('amount') ?? '').replace(',', '.'),
        date: String(data.get('date') ?? '')
      });
      p.budgetMonth = String(data.get('date'));
      close();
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
  aria-labelledby="card-action-title"
  oncancel={(e) => {
    if (saving) e.preventDefault();
    else close();
  }}
  onclose={close}
>
  <h2 id="card-action-title">
    {action === 'charge' ? 'Add Charge' : action === 'repay' ? 'Repay Debt' : card.title}
  </h2>
  {#if !action}
    <p class="budget-muted">Outstanding debt {euro(cents(card.details.debt) ?? 0)}</p>
    <div class="budget-actions">
      <button class="budget-button" onclick={() => (action = 'charge')}>Add Charge</button>
      <button class="budget-button" onclick={() => (action = 'repay')}>Repay Debt</button>
      <button class="budget-button" onclick={close}>Cancel</button>
    </div>
  {:else}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        void submit(e.currentTarget);
      }}
    >
      {#if message}<p class="budget-error" role="alert">{message}</p>{/if}
      <fieldset class="budget-editor-fieldset" disabled={saving}>
        <div class="budget-form-grid">
          <div class={{ 'budget-amount-row': action === 'repay' }}>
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
            {#if action === 'repay'}
              <button
                type="button"
                class="budget-button budget-max-button"
                onclick={() => (amount = ((cents(card.details.debt) ?? 0) / 100).toFixed(2))}
              >
                Max
              </button>
            {/if}
          </div>
          <label>Date<input name="date" type="date" value={p.today} required /></label>
        </div>
        <div class="budget-dialog-actions">
          <button
            type="button"
            class="budget-button"
            onclick={() => {
              action = undefined;
              message = '';
            }}
          >
            Back
          </button>
          <button type="button" class="budget-button" onclick={close}>Cancel</button>
          <button type="submit" class="budget-button budget-primary">
            {action === 'charge' ? 'Add Charge' : 'Repay Debt'}
          </button>
        </div>
      </fieldset>
    </form>
  {/if}
</dialog>
