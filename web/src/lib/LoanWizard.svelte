<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { planner } from './planner.svelte';
  import { monthAt } from './domain';
  import type { Draft } from './model';
  import {
    inputs,
    loanWizardPayload,
    loanWizardStepsFor,
    loanWizardValidate,
    type WizardDraft
  } from './loans-wizard';

  let { initial }: { initial: Draft } = $props();
  const p = planner();
  let draft = $state<WizardDraft>(
    untrack(() => ({
      title: initial.title,
      years: '30',
      term_months: '0',
      first_payment_date: monthAt(p.today, 1),
      payment_day: '1',
      ...initial.details
    }))
  );
  const choices = [
    ['personal', 'Loan', 'Personal or other borrowing'],
    ['mortgage', 'Mortgage', 'A property purchase']
  ] as const;
  let dialog: HTMLDialogElement;
  let form: HTMLFormElement;
  let index = $state(0),
    busy = $state(false),
    message = $state('');
  const steps = $derived(loanWizardStepsFor(draft.loan_type));
  const step = $derived(steps[index]);
  onMount(() => dialog.showModal());
  function close() {
    if (!busy) {
      p.editor = null;
      dialog.close();
    }
  }
  async function show(i: number, error = '') {
    index = i;
    message = error;
    await tick();
    form.querySelector('input')?.focus();
  }
  async function advance(skip = false) {
    if (busy) return;
    if (skip) for (const key of step.fields) draft[key] = '';
    else if ([...form.querySelectorAll('input')].some((input) => input.validity.badInput)) {
      message = 'Enter a valid number.';
      return;
    }
    message = loanWizardValidate(step, draft);
    if (message) return;
    if (index < steps.length - 1) return show(index + 1);
    for (const [i, s] of steps.entries()) {
      const error = loanWizardValidate(s, draft);
      if (error) return show(i, error);
    }
    busy = true;
    try {
      const item = loanWizardPayload(draft);
      await p.send({ op: 'save', item, keep: [] }, [], true);
      busy = false;
      close();
    } catch (e) {
      message = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class="loan-dialog loan-wizard"
  aria-labelledby="loan-wizard-heading"
  data-busy={busy || undefined}
  oncancel={(e) => (busy ? e.preventDefault() : close())}
>
  <form
    bind:this={form}
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      advance();
    }}
  >
    <div class="loan-dialog-heading" id="loan-wizard-heading">Add loan</div>
    <p class="loan-wizard-progress" aria-live="polite">
      Step {index + 1} of {steps.length}{step.optional ? ' · Optional' : ''}
    </p>
    <progress
      class="loan-wizard-bar"
      aria-label="Loan setup progress"
      max={steps.length}
      value={index + 1}
    ></progress>
    <div class="loan-wizard-content">
      <h2 class="loan-wizard-title">{step.title}</h2>
      <div class="loan-wizard-fields">
        {#if index === 0}
          <fieldset class="loan-wizard-choices">
            <legend>Loan type</legend>
            {#each choices as [value, label, description]}
              <label class="loan-wizard-choice">
                <input
                  type="radio"
                  name="loan_type"
                  {value}
                  checked={draft.loan_type === value}
                  onclick={() => {
                    draft.loan_type = value;
                    show(1);
                  }}
                />
                <span><strong>{label}</strong><small>{description}</small></span>
              </label>
            {/each}
          </fieldset>
        {:else}
          {#each step.fields as key (key)}
            {const f = $derived(inputs[key])}
            <label>
              {f.label}<input
                name={key}
                type={f.type || 'number'}
                inputmode={f.type ? undefined : f.step === 1 ? 'numeric' : 'decimal'}
                required={f.required}
                min={f.type ? undefined : (f.min ?? 0)}
                max={f.type ? undefined : (f.max ?? 1e12)}
                step={f.type ? undefined : (f.step ?? 0.01)}
                value={draft[key] ?? ''}
                oninput={(e) => {
                  draft[key] = e.currentTarget.value;
                  message = '';
                }}
              />
            </label>
          {/each}
        {/if}
      </div>
    </div>
    <p class="loan-error" role="alert">{message}</p>
    <div class="loan-dialog-actions">
      <button type="button" class="loan-button" onclick={close} disabled={busy}>Cancel</button>
      <div class="loan-wizard-navigation">
        {#if index > 0}<button
            type="button"
            class="loan-button"
            onclick={() => show(index - 1)}
            disabled={busy}
          >
            Back
          </button>{/if}
        {#if step.optional}<button
            type="button"
            class="loan-button"
            disabled={busy}
            onclick={() => advance(true)}
          >
            Skip
          </button>{/if}
        <button class="loan-button loan-primary" disabled={busy}>
          {index === steps.length - 1 ? 'Save analysis' : 'Next'}
        </button>
      </div>
    </div>
  </form>
</dialog>
