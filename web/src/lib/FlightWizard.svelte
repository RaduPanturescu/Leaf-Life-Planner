<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { dayKey } from './domain';
  import { flightInput, type Flight } from './flights';

  type Draft = Pick<Flight, 'date' | 'origin' | 'destination' | 'airline' | 'flightNumber' | 'notes'>;
  let { flight, save, close }: {
    flight?: Flight;
    save: (draft: Draft, original?: Flight) => Promise<void>;
    close: () => void;
  } = $props();

  let draft = $state<Draft>(untrack(() => flight
    ? { date: flight.date, origin: flight.origin, destination: flight.destination, airline: flight.airline, flightNumber: flight.flightNumber, notes: flight.notes }
    : { date: dayKey(), origin: '', destination: '', airline: '', flightNumber: '', notes: '' }));
  let dialog: HTMLDialogElement;
  let form: HTMLFormElement;
  let index = $state(0);
  let busy = $state(false);
  let message = $state('');
  const steps = ['When did you fly?', 'Where did you fly?', 'Flight details', 'Add a memory'];

  onMount(() => dialog.showModal());

  function validate(step: number) {
    if (step === 0 && !flightInput.shape.date.safeParse(draft.date).success)
      return 'Enter a valid flight date.';
    if (step === 1 && (!draft.origin.trim() || !draft.destination.trim()))
      return 'Enter both the departure and destination airports.';
    if (step === 1 && (!flightInput.shape.origin.safeParse(draft.origin.trim()).success ||
      !flightInput.shape.destination.safeParse(draft.destination.trim()).success))
      return 'Airport names must be at most 100 UTF-8 bytes and contain no control characters.';
    if (step === 2 && (!flightInput.shape.airline.safeParse(draft.airline.trim()).success ||
      !flightInput.shape.flightNumber.safeParse(draft.flightNumber.trim()).success))
      return 'Airline and flight number must fit their limits and contain no control characters.';
    if (step === 3 && !flightInput.shape.notes.safeParse(draft.notes.trim()).success)
      return 'Notes must be at most 4000 UTF-8 bytes and contain no unsupported control characters.';
    return '';
  }
  async function show(step: number) {
    index = step;
    message = '';
    await tick();
    form.querySelector<HTMLElement>('input, textarea')?.focus();
  }
  async function advance() {
    if (busy) return;
    message = validate(index);
    if (message) return;
    if (index < steps.length - 1) return show(index + 1);
    for (let i = 0; i < steps.length; i++) {
      const error = validate(i);
      if (error) {
        await show(i);
        message = error;
        return;
      }
    }
    busy = true;
    try {
      await save({
        date: draft.date, origin: draft.origin.trim(), destination: draft.destination.trim(),
        airline: draft.airline.trim(), flightNumber: draft.flightNumber.trim(), notes: draft.notes.trim()
      }, flight);
      close();
    } catch (error) {
      message = error instanceof Error ? error.message : 'Could not save your flight.';
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} class="loan-dialog loan-wizard flight-wizard" aria-labelledby="flight-wizard-heading"
  oncancel={(event) => { if (busy) event.preventDefault(); else close(); }}>
  <form bind:this={form} novalidate onsubmit={(event) => { event.preventDefault(); void advance(); }}>
    <div class="loan-dialog-heading" id="flight-wizard-heading">{flight ? 'Edit flight' : 'Add flight'}</div>
    <p class="loan-wizard-progress" aria-live="polite">Step {index + 1} of {steps.length}{index > 1 ? ' · Optional' : ''}</p>
    <progress class="loan-wizard-bar" aria-label="Flight setup progress" max={steps.length} value={index + 1}></progress>
    <div class="loan-wizard-content">
      <h2 class="loan-wizard-title">{steps[index]}</h2>
      <div class="loan-wizard-fields">
        {#if index === 0}
          <label>Flight date<input type="date" bind:value={draft.date} required /></label>
        {:else if index === 1}
          <label>From<input type="text" bind:value={draft.origin} maxlength="100" placeholder="e.g. BUD" required /></label>
          <label>Destination<input type="text" bind:value={draft.destination} maxlength="100" placeholder="e.g. LHR" required /></label>
        {:else if index === 2}
          <label>Airline<input type="text" bind:value={draft.airline} maxlength="100" /></label>
          <label>Flight number<input type="text" bind:value={draft.flightNumber} maxlength="40" /></label>
        {:else}
          <label class="flight-notes">Notes<textarea bind:value={draft.notes} maxlength="4000" rows="5"></textarea></label>
        {/if}
      </div>
    </div>
    <p class="loan-error" role="alert">{message}</p>
    <div class="loan-dialog-actions">
      <button type="button" class="loan-button" onclick={close} disabled={busy}>Cancel</button>
      <div class="loan-wizard-navigation">
        {#if index > 0}<button type="button" class="loan-button" onclick={() => show(index - 1)} disabled={busy}>Back</button>{/if}
        <button class="loan-button loan-primary" disabled={busy}>{index === steps.length - 1 ? 'Save flight' : 'Next'}</button>
      </div>
    </div>
  </form>
</dialog>

<style>
  .flight-notes { grid-column: 1 / -1; }
  textarea { width: 100%; resize: vertical; padding: 10px; border: 1px solid var(--loan-line); border-radius: 7px; background: var(--loan-surface); color: var(--loan-ink); font: inherit; }
  textarea:focus-visible { outline: 3px solid #79bbaa; outline-offset: 2px; }
</style>
