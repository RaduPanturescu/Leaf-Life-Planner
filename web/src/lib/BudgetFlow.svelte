<script lang="ts">
  import { axisMoney, smoothPath } from './budget';
  import { euro, formatDate, day, totals, monthAt } from './domain';
  import type { Item } from './model';
  import { planner } from './planner.svelte';
  let { month, transactions }: { month: string; transactions: Item[] } = $props();
  const p = planner();
  const range = $derived(p.budgetRange);
  const visible = $derived(p.budgetUi.series);
  const series = [
    ['income', 'Income', 'income'],
    ['expense', 'Spending', 'spend'],
    ['net', 'Net', 'net']
  ] as const;
  const monthly = $derived(
    Array.from({ length: range }, (_, i) => {
      const date = monthAt(month, i - range + 1);
      const v = totals(transactions, date);
      const label = formatDate(date, { month: 'short', year: 'numeric' });
      const short = day(date).toLocaleDateString('en-US', { month: 'short' });
      const full =
        range === 12
          ? day(date).toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
          : short;
      return {
        ...v,
        short,
        full,
        description: `${label}: income ${euro(v.income)}, spending ${euro(v.expense)}, net ${euro(v.net)}`
      };
    })
  );
  const max = $derived(Math.max(1, ...monthly.flatMap((v) => [v.income, v.expense, Math.abs(v.net)])));
  const net = $derived(monthly[range - 1].net);
  const path = $derived(
    smoothPath(monthly.map((v, i) => ({ x: ((i + 0.5) * 1000) / range, y: 80 - (v.net / max) * 80 })))
  );
  function y(value: number) {
    return 50 - (value / max) * 50;
  }
</script>

<div class="budget-plot-layout">
  <div class="budget-chart-viewport">
    <div
      class="budget-chart"
      data-range={range}
      role="list"
      aria-label={`Monthly income, spending, and net cash flow over ${range} months`}
      style:grid-template-columns={`repeat(${range}, minmax(0, 1fr))`}
    >
      {#each monthly as m}
        <div class="budget-chart-column" role="listitem" aria-label={m.description}>
          <div class="budget-bars">
            <div
              class="budget-bar budget-bar-income"
              style:height={(m.income / max) * 50 + '%'}
              style:bottom="50%"
              hidden={!visible.income}
              aria-hidden="true"
            ></div>
            <div
              class="budget-bar budget-bar-expense"
              style:height={(m.expense / max) * 50 + '%'}
              style:top="50%"
              hidden={!visible.expense}
              aria-hidden="true"
            ></div>
          </div>
          <small>
            <span class="budget-month-short">{m.short}</span><span class="budget-month-full">
              {m.full}
            </span>
          </small>
        </div>
      {/each}
      <svg
        class={['budget-net-line', { 'is-hidden': !visible.net }]}
        viewBox="0 0 1000 160"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </div>
  </div>
  <div class="budget-flow-axis" aria-hidden="true">
    {#each [max, 0, -max] as value}
      <span
        class="budget-axis-tick"
        style:top={y(value) + '%'}
        hidden={visible.net && Math.abs(y(value) - y(net)) * 2.6 < 16}
      >
        {axisMoney(value)}
      </span>
    {/each}
    <span class="budget-axis-indicator" style:top={y(net) + '%'} hidden={!visible.net}>
      {axisMoney(net)}
    </span>
  </div>
</div>
<div class="budget-legend">
  {#each series as [key, label, style]}
    <button
      type="button"
      class={['budget-legend-toggle', 'budget-legend-' + style, { 'is-hidden': !visible[key] }]}
      aria-pressed={visible[key]}
      aria-label={`${visible[key] ? 'Hide' : 'Show'} ${label.toLowerCase()} series`}
      onclick={() => (visible[key] = !visible[key])}
    >
      {label}
    </button>
  {/each}
</div>
