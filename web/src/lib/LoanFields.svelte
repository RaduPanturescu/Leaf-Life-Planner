<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { planner } from './planner.svelte';
  import type { Item, Draft } from './model';
  import Showcase from './Showcase.svelte';
  import Hold from './Hold.svelte';
  import { loanDefaults, loanTypes, costFields, financed } from './loans';
  import { inputs, editorTerms } from './loans-wizard';
  const p = planner();
  let { initial, item, startEditing = false }: { initial: Draft; item: Item; startEditing?: boolean } = $props();
  let title = $state(untrack(() => initial.title));
  let d = $state(untrack(() => loanDefaults(initial, p.today)));
  const short = untrack(() => Number(d.years) < 1);
  const fields = [...editorTerms, ...costFields, 'payments_made'] as const;
  let dialog: HTMLDialogElement;
  let editing = $state(untrack(() => startEditing)),
    busy = $state(false),
    message = $state('');
  onMount(() => dialog.showModal());
  async function swap(edit: boolean) {
    if (busy) return;
    editing = edit;
    await tick();
    dialog.scrollTop = 0;
    dialog
      .querySelector<HTMLButtonElement>(edit ? '.showcase-back' : '.showcase-actions .showcase-edit')
      ?.focus();
  }
  function close() {
    if (!busy) {
      p.editor = null;
      dialog.close();
    }
  }
  async function remove() {
    if (busy) return;
    busy = true;
    try {
      await p.send({ op: 'delete', id: item.id, version: item.updated_at });
    } finally {
      busy = false;
    }
    close();
  }
  async function save() {
    if (busy) return;
    message = '';
    busy = true;
    try {
      if (!title.trim()) throw new Error('Enter a property or loan name.');
      const details = $state.snapshot(d);
      details.principal = String(financed(details));
      const draft = { ...initial, title: title.trim(), date: null, details };
      await p.send(
        { op: 'save', id: item.id, version: item.updated_at, item: draft, keep: [] },
        [],
        true
      );
      busy = false;
      close();
    } catch (error) {
      message = (error as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="loan-dialog has-showcase"
  aria-labelledby={editing ? 'loan-edit-title' : 'showcase-title'}
  data-busy={busy || undefined}
  oncancel={(e) => (busy ? e.preventDefault() : close())}
>
  <div class={['showcase-shell', { 'showcase-editing': editing }]}>
    <Showcase {item} {editing} {busy} {close} {remove} edit={() => swap(true)} />
    <form
      inert={!editing}
      aria-hidden={!editing}
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <button type="button" class="showcase-back" onclick={() => swap(false)}>← Back to details</button>
      <div class="loan-dialog-heading" id="loan-edit-title">Edit loan</div>
      <label class="loan-field-full">
        Property or loan name<input
          name="title"
          type="text"
          required
          maxlength="200"
          bind:value={title}
        />
      </label>
      <label>
        Loan type<select name="loan_type" bind:value={d.loan_type}>
          {#each Object.entries(loanTypes) as [key, label]}<option value={key}>{label}</option>{/each}
        </select>
      </label>
      {#each fields as key}
        {const f = $derived(inputs[key])}
        {#if key === 'property_tax_annual'}<h3 class="loan-form-subhead loan-field-full">
            Property costs & rent
          </h3>{/if}
        <label>
          {key === 'property_price'
            ? 'Property / purchase price (€)'
            : key === 'monthly_rent'
              ? f.label + ', optional'
              : f.label}
          <input
            name={key}
            type={f.type || 'number'}
            inputmode={f.type ? undefined : key === 'years' && short ? 'decimal' : f.step === 1 ? 'numeric' : 'decimal'}
            required={f.required || key === 'payments_made'}
            min={f.type ? undefined : key === 'years' && short ? 0.01 : (f.min ?? 0)}
            max={f.type ? undefined : (f.max ?? 1e12)}
            step={f.type ? undefined : key === 'years' && short ? 'any' : (f.step ?? 0.01)}
            value={d[key] ?? '0'}
            oninput={(e) => (d[key] = e.currentTarget.value)}
          />
        </label>
      {/each}
      <p role="alert" class="loan-error">{message}</p>
      <div class="loan-dialog-actions">
        <Hold
          class="loan-delete"
          confirmation={'Delete the analysis for "' + item.title + '"? This cannot be undone.'}
          label="delete"
          disabled={busy}
          action={() => remove().catch((e) => (message = e.message))}
        />
        <button type="button" class="loan-button" onclick={close} disabled={busy}>Cancel</button>
        <button class="loan-button loan-primary" disabled={busy}>Save analysis</button>
      </div>
    </form>
  </div>
</dialog>
