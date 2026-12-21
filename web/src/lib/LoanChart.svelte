<script module lang="ts">
  import type { Planner } from './planner.svelte';
  type Mode = 'next' | 'full';
  // Remember each loan's chart period until the current planner session ends.
  const chartModes = new WeakMap<Planner, Map<string, Mode>>();
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { planner } from './planner.svelte';
  import { loanChartBreakdown, type LoanAnalysis } from './loans';
  import { formatDate, euro } from './domain';
  import Odometer from './Odometer.svelte';
  let { id, analysis }: { id: string; analysis: LoanAnalysis } = $props();
  const p = planner();
  const prefs = chartModes.get(p) ?? new Map<string, Mode>();
  chartModes.set(p, prefs);
  const modes = [
    ['next', 'Next payment'],
    ['full', 'Full loan']
  ] as const;
  let mode = $state<Mode>(untrack(() => prefs.get(id) ?? 'next'));
  let hovered = $state<number | null>(null),
    focused = $state<number | null>(null);
  const breakdown = $derived(loanChartBreakdown(analysis, mode));
  const segments = $derived.by(() => {
    const principalShare = breakdown?.total ? (100 * breakdown.principal) / breakdown.total : 0;
    return (['principal', 'interest'] as const).map((key, i) => {
      const share = breakdown ? (i === 0 ? principalShare : 100 - principalShare) : 0;
      const start = i === 0 ? 0 : principalShare;
      const angle = ((start + share / 2) * Math.PI) / 50;
      return {
        key,
        label: i === 0 ? 'Principal' : 'Interest',
        amount: euro((breakdown?.[key] ?? 0) * 100),
        share,
        start,
        x: Math.cos(angle) * 5 + 'px',
        y: Math.sin(angle) * 5 + 'px'
      };
    });
  });
  const active = $derived(breakdown ? (hovered ?? focused) : null);
  const displayed = $derived(segments[active ?? 0]);
</script>

<section class="loan-analysis-panel loan-chart-panel">
  <h4>Principal vs. interest</h4>
  <div class="loan-chart-switch" role="group" aria-label="Chart period">
    {#each modes as [key, label]}
      <button
        type="button"
        class="loan-chart-option"
        aria-pressed={mode === key}
        onclick={() => {
          mode = key;
          prefs.set(id, key);
          hovered = focused = null;
        }}
      >
        {label}
      </button>
    {/each}
  </div>
  <p class="loan-chart-caption" aria-live="polite">
    {mode === 'full'
      ? 'Estimated full loan'
      : breakdown?.payment
        ? 'Next: installment ' + breakdown.payment.number + ' · ' + formatDate(breakdown.payment.dateKey)
        : 'All installments paid'}
  </p>
  <div class="loan-donut">
    <svg
      viewBox="0 0 200 200"
      role="group"
      aria-label={mode === 'full'
        ? 'Full loan principal and interest breakdown'
        : breakdown
          ? 'Next payment principal and interest breakdown'
          : 'No next payment; loan paid off'}
    >
      <g transform="rotate(-90 100 100)">
        {#each segments as part, i}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Each segment exposes the same details on focus as on hover.) -->
          <circle
            class={['loan-donut-segment loan-donut-' + part.key, { 'is-active': i === active }]}
            cx="100"
            cy="100"
            r="70"
            pathLength="100"
            role="img"
            aria-label={part.label + ': ' + part.amount + ', ' + part.share.toFixed(1) + '%'}
            stroke-dasharray={part.share + ' ' + (100 - part.share)}
            stroke-dashoffset={-part.start}
            style:--segment-x={part.x}
            style:--segment-y={part.y}
            tabindex={part.share > 0 ? 0 : -1}
            onpointerenter={() => (hovered = i)}
            onpointerleave={() => (hovered = null)}
            onfocus={() => (focused = i)}
            onblur={() => (focused = null)}
          />
        {/each}
      </g>
    </svg>
    <div class="loan-donut-center">
      <strong>
        {#if breakdown}<Odometer
            value={displayed.share.toFixed(active === null ? 0 : 1) + '%'}
          />{:else}Paid off{/if}
      </strong>
      <span>{breakdown ? displayed.label : 'No next payment'}</span>
      <small>{breakdown && active !== null ? displayed.amount : ''}</small>
    </div>
  </div>
  <div class="loan-analysis-legend">
    {#each segments as part, i}
      <div
        role="presentation"
        class={['loan-legend-row loan-legend-row-' + part.key, { 'is-active': active === i }]}
        onpointerenter={() => (hovered = i)}
        onpointerleave={() => (hovered = null)}
      >
        <span class={'loan-legend-' + part.key}>{part.label}</span>
      </div>
    {/each}
  </div>
</section>

<style>
  .loan-donut-center :global(span.odometer),
  .loan-donut-center :global(.odometer span) {
    font-size: inherit;
    color: inherit;
  }
</style>
