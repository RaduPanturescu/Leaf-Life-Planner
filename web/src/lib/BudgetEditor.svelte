<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { planner } from './planner.svelte';
  import { categories, type EditorState, type Draft, type Details } from './model';
  import { cardLabels, categoryLabel, customCategory, validBudget, validNickname } from './budget';
  import Hold from './Hold.svelte';
  import Showcase from './Showcase.svelte';

  /** Budget details are always decimal strings, including negative opening balances. */
  let { editor }: { editor: EditorState } = $props();
  const p = planner();
  const { draft, item } = untrack(() => editor);
  const d = draft.details;
  const card = d.budget_type === 'card';
  const cardCreateId = card && !item ? crypto.randomUUID() : '';
  const worth = d.budget_type === 'net_worth';
  const title = worth
    ? (item ? 'Edit' : 'Set') + ' starting net worth'
    : (item ? 'Edit' : 'Add') + (card ? ' credit card' : ' transaction');
  const titleId = worth ? 'budget-worth-dialog-title' : 'budget-dialog-title';
  const hasShowcase = !!item && !worth;
  const expiryRequired = !item || !!d.expiry_month;
  let dialog: HTMLDialogElement;
  let editing = $state(!hasShowcase);
  let message = $state('');
  let saving = $state(false);
  let busy = $derived(saving || p.busy);
  let selectedCategory = $state(
    d.category && Object.hasOwn(categories, d.category) ? d.category : 'other'
  );
  let customName = $state(
    d.category && !Object.hasOwn(categories, d.category) ? categoryLabel(d.category) : ''
  );

  onMount(() => dialog.showModal());
  function close() {
    dialog.close();
    p.editor = null;
  }
  async function swap(next: boolean) {
    editing = next;
    await tick();
    dialog.scrollTop = 0;
    dialog
      .querySelector<HTMLButtonElement>(editing ? '.showcase-back' : '.showcase-actions .showcase-edit')
      ?.focus({ preventScroll: true });
  }
  async function remove() {
    if (!item || busy) return;
    saving = true;
    try {
      await p.send({ op: 'delete', id: item.id, version: item.updated_at });
      close();
    } finally {
      saving = false;
    }
  }
  async function submit(form: HTMLFormElement) {
    if (busy || !editing) return;
    const data = new FormData(form);
    const get = (key: string) => String(data.get(key) ?? '').trim();
    const name = worth ? 'Starting net worth' : get('title');
    if (!name || new TextEncoder().encode(name).length > 200) {
      message = 'Enter a name of at most 200 bytes.';
      return;
    }
    if (card && !validNickname(name)) {
      message = 'Enter a nickname and keep card numbers and security codes private.';
      return;
    }
    const month = get('expiry_month'),
      year = get('expiry_year');
    if (card && !!month !== !!year) {
      message = 'Enter a valid expiry month and year.';
      return;
    }
    const details: Details = card
      ? {
          budget_type: 'card',
          brand: get('brand') as Details['brand'],
          debt: item ? d.debt : get('debt'),
          limit: get('limit'),
          ...(month ? { expiry_month: year + '-' + month } : {})
        }
      : worth
        ? { budget_type: 'net_worth', amount: get('amount') }
        : {
            budget_type: 'transaction',
            amount: get('amount').replace(',', '.'),
            category:
              get('category') === 'other' ? customCategory(get('custom_category')) : get('category'),
            direction: get('direction') as Details['direction']
          };
    const payload: Draft = {
      kind: 'budget',
      title: name,
      date: card ? null : get('date'),
      notes: '',
      priority: item?.priority ?? 'medium',
      completed: false,
      details
    };
    if (!validBudget(payload)) {
      message = 'Enter valid amounts and a category of at most 200 bytes without control characters.';
      return;
    }
    saving = true;
    message = '';
    try {
      if (card && !item)
        await p.send({ op: 'card_create', createId: cardCreateId, item: payload, date: p.today });
      else
        await p.send(
          { op: 'save', item: payload, id: item?.id, version: item?.updated_at, keep: [] },
          [],
          true
        );
      if (!item && card) p.budgetUi.card = 0;
      if (!worth && payload.date) p.budgetMonth = payload.date;
      close();
    } catch (error) {
      message =
        error instanceof TypeError
          ? 'Connection lost. Reload and check the card before retrying.'
          : (error as Error).message;
    } finally {
      saving = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class={['budget-dialog', { 'has-showcase': hasShowcase }]}
  data-busy={busy ? 'true' : undefined}
  aria-labelledby={editing ? titleId : 'showcase-title'}
  oncancel={(e) => {
    if (busy) e.preventDefault();
    else p.editor = null;
  }}
  onclose={() => {
    if (p.editor === editor) p.editor = null;
  }}
>
  <div class={{ 'showcase-shell': hasShowcase, 'showcase-editing': hasShowcase && editing }}>
    {#if hasShowcase && item}
      <Showcase {item} {editing} {busy} {close} {remove} edit={() => swap(true)} />
    {/if}
    <form
      inert={!editing}
      aria-hidden={!editing}
      onsubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget);
      }}
    >
      {#if hasShowcase}<button
          type="button"
          class="showcase-back"
          disabled={busy}
          onclick={() => swap(false)}
        >
          ← Back to details
        </button>{/if}
      <h2 id={titleId}>{title}</h2>
      {#if card}<p class="budget-muted">
          Manual tracking only. Never enter card numbers or security codes.
        </p>
      {:else if worth}<p class="budget-muted">
          Enter your net worth at the start of this date, including existing debts. Income and spending
          on or after it, including card charges, are included. Repayments are transfers.
        </p>
      {/if}
      {#if message}<p class="budget-error" role="alert">{message}</p>{/if}
      <fieldset class="budget-editor-fieldset" disabled={busy}>
        <div class="budget-form-grid">
          {#if !worth}<label>
              {card ? 'Card nickname' : 'Transaction name'}<input
                name="title"
                type="text"
                value={draft.title}
                required
                maxlength="200"
              />
            </label>{/if}
          {#if card}
            <label>
              Card brand<select name="brand" value={d.brand ?? 'visa'}>
                {#each Object.entries(cardLabels) as [key, label]}<option value={key}>
                    {label}
                  </option>{/each}
              </select>
            </label>
            <label>
              Expiry month (MM)<input
                name="expiry_month"
                type="text"
                inputmode="numeric"
                placeholder="MM"
                maxlength="2"
                pattern="(0[1-9]|1[0-2])"
                value={d.expiry_month?.slice(5) ?? ''}
                required={expiryRequired}
              />
            </label>
            <label>
              Expiry year (YYYY)<input
                name="expiry_year"
                type="text"
                inputmode="numeric"
                placeholder="YYYY"
                maxlength="4"
                pattern={'(20[0-9]{2}|2100)'}
                value={d.expiry_month?.slice(0, 4) ?? ''}
                required={expiryRequired}
              />
            </label>
            {#if !item}<label>
                Outstanding debt (€)<input
                  name="debt"
                  type="number"
                  inputmode="decimal"
                  step="0.01"
                  min="0"
                  max="1000000000"
                  value={d.debt ?? '0'}
                  required
                />
              </label>{/if}
            <label>
              Credit limit (€)<input
                name="limit"
                type="number"
                inputmode="decimal"
                step="0.01"
                min="0.01"
                max="1000000000"
                value={d.limit ?? ''}
                required
              />
            </label>
          {:else}
            {#if !worth}<label>
                Type<select name="direction" value={d.direction ?? 'expense'}>
                  <option value="expense">Expense</option><option value="income">Income</option>
                </select>
              </label>{/if}
            <label>
              {#if worth}
                Starting net worth (€)<input
                  name="amount"
                  type="number"
                  step="0.01"
                  min="-1000000000"
                  max="1000000000"
                  value={d.amount ?? ''}
                  required
                />
              {:else}
                Amount (€)<input
                  name="amount"
                  type="text"
                  inputmode="decimal"
                  pattern={'[0-9]{1,10}([.,][0-9]{1,2})?'}
                  title="Enter an amount with up to two decimal places."
                  value={d.amount ?? ''}
                  required
                />
              {/if}
            </label>
            {#if !worth}<label>
                Category<select name="category" aria-label="Category" bind:value={selectedCategory}>
                  {#each Object.entries(categories) as [key, label]}<option value={key}>
                      {label}
                    </option>{/each}
                </select>
              </label>
              {#if selectedCategory === 'other'}
                <label>
                  Custom category (optional)<input
                    name="custom_category"
                    type="text"
                    maxlength="200"
                    bind:value={customName}
                  />
                </label>
              {/if}
            {/if}
            <label>
              {worth ? 'Starting date' : 'Date'}<input
                name="date"
                type="date"
                value={draft.date ?? p.today}
                required
              />
            </label>
          {/if}
        </div>
        <div class="budget-dialog-actions">
          {#if hasShowcase}<Hold
              class="budget-delete"
              label="delete"
              confirmation={'Delete "' + item?.title + '"? This cannot be undone.'}
              disabled={busy}
              action={() => remove().catch((error) => (message = error.message))}
            />{/if}
          <button type="button" class="budget-button" onclick={close}>Cancel</button>
          <button type="submit" class="budget-button budget-primary">Save</button>
        </div>
      </fieldset>
    </form>
  </div>
</dialog>
