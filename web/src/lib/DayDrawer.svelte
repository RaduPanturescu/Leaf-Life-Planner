<script lang="ts">
  import { onMount } from 'svelte';
  import Entry from './Entry.svelte';
  import Hold from './Hold.svelte';
  import LoanRow from './LoanRow.svelte';
  import { occurrenceGroup, formatDate, monthAt, shift, type Occurrence } from './domain';
  import type { Colors } from './model';
  import { planner } from './planner.svelte';

  let {
    open = $bindable(false),
    palette,
    complete
  }: {
    open: boolean;
    palette: readonly (readonly [keyof Colors, string])[];
    complete: () => void;
  } = $props();
  const p = planner();
  let dialog: HTMLDialogElement;
  let closing = $state(false);
  const entries = $derived(p.entries(p.selected).filter((entry) => p.filters[occurrenceGroup(entry)]));
  const schedule = $derived.by(() => {
    const untimed: Occurrence[] = [];
    const hours: Occurrence[][] = Array.from({ length: 24 }, () => []);
    for (const entry of entries) {
      const time = entry.item.details.time;
      if (time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) hours[Number(time.slice(0, 2))].push(entry);
      else untimed.push(entry);
    }
    for (const hour of hours) hour.sort((a, b) => a.item.details.time!.localeCompare(b.item.details.time!));
    return { untimed, hours };
  });

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  onMount(() => {
    dialog.addEventListener('animationcancel', finishClosing);
    return () => dialog.removeEventListener('animationcancel', finishClosing);
  });

  function moveDay(amount: number) {
    p.selected = shift(p.selected, amount);
    p.month = monthAt(p.selected);
  }

  function closeDrawer() {
    if (closing) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) dialog.close();
    else closing = true;
  }

  function finishClosing(event: AnimationEvent) {
    if (event.target === dialog && event.animationName === 'day-drawer-exit' && closing) dialog.close();
  }
</script>

<dialog
  class={['day-drawer', { 'is-closing': closing }]}
  bind:this={dialog}
  aria-label="Day details"
  onclose={() => (open = false)}
  oncancel={(event) => {
    event.preventDefault();
    closeDrawer();
  }}
  onclick={(event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) closeDrawer();
  }}
  onanimationend={finishClosing}
>
  <header class="day-drawer-header">
    <div class="day-drawer-heading">
      <h2>{formatDate(p.selected, { dateStyle: 'full' })}</h2>
      <div class="day-drawer-navigation">
        <button type="button" class="soft" aria-label="Previous day" onclick={() => moveDay(-1)}>‹</button>
        <button type="button" class="soft" aria-label="Next day" onclick={() => moveDay(1)}>›</button>
        <button type="button" class="soft" aria-label="Close day details" onclick={closeDrawer}>×</button>
      </div>
    </div>
    <div class="day-drawer-actions">
      <button type="button" class="secondary" onclick={() => p.create('event', p.selected)}>+ Add to this day</button>
      <Hold
        label="clear day"
        disabled={p.busy}
        action={complete}
        confirmation="Mark open items on the selected day complete? Loan installments must be completed individually."
      />
    </div>
    <div class="day-drawer-filters" role="group" aria-label="Day filters">
      {#each palette as [key, label]}
        <button
          type="button"
          class="calendar-filter"
          aria-pressed={p.filters[key]}
          onclick={() => (p.filters[key] = !p.filters[key])}
        ><i class={'legend-dot ' + (key === 'todo' ? 'task' : key) + '-dot'} aria-hidden="true"></i>{label}</button>
      {/each}
    </div>
  </header>
  <div class="day-drawer-body">
    {#if p.notice}
      <div class="notice row" role="alert">
        {p.notice}<button class="push" aria-label="Dismiss" onclick={() => (p.notice = '')}>×</button>
      </div>
    {/if}
    <section class="day-drawer-untimed" aria-labelledby="day-untimed-title">
      <h3 id="day-untimed-title">Any time</h3>
      {#each schedule.untimed as entry (entry.item.id)}
        {#if entry.installment}<LoanRow {entry} />{:else}<Entry {...entry} inDrawer />{/if}
      {:else}
        <p class="day-drawer-empty">No untimed items.</p>
      {/each}
    </section>
    <section class="day-timeline" aria-label="Hourly schedule">
      {#each schedule.hours as hour, index (index)}
        <div class="day-hour" data-hour={String(index).padStart(2, '0')}>
          <div class="day-hour-label">{String(index).padStart(2, '0')}:00</div>
          <div class="day-hour-items">
            {#each hour as entry (entry.item.id)}
              <div class="day-timed-entry">
                <time>{entry.item.details.time}</time>
                {#if entry.installment}<LoanRow {entry} />{:else}<Entry {...entry} inDrawer />{/if}
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </section>
  </div>
</dialog>
