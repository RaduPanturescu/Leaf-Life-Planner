<script lang="ts">
  import { tick } from 'svelte';
  import { planner } from './planner.svelte';
  import { cents, euro, formatDate, isTransaction, monthAt, totals } from './domain';
  import { categoryLabel, worthSeries } from './budget';
  import BudgetFlow from './BudgetFlow.svelte';
  import BudgetCards from './BudgetCards.svelte';
  import BudgetWorth from './BudgetWorth.svelte';
  import BudgetAmount from './BudgetAmount.svelte';
  const p = planner();
  const ui = $derived(p.budgetUi);
  let recentExpanded = $state(false);
  const month = $derived(monthAt(p.budgetMonth));
  const monthLabel = $derived(formatDate(month, { month: 'long', year: 'numeric' }));
  const items = $derived(p.data.items.filter((i) => i.kind === 'budget'));
  const transactions = $derived(items.filter(isTransaction));
  const cards = $derived(items.filter((i) => i.details.budget_type === 'card'));
  const baseline = $derived(items.find((i) => i.details.budget_type === 'net_worth'));
  const summary = $derived(totals(transactions, month));
  const current = $derived(
    worthSeries(transactions, baseline, baseline?.date ?? p.today, p.today).at(-1)?.value
  );
  const worthText = $derived(
    current === undefined ? (baseline ? 'Not available yet' : 'Not set') : euro(current)
  );
  const recent = $derived(
    items
      .filter((i) => isTransaction(i) || i.details.budget_type === 'card_entry')
      .filter((i) => i.date?.startsWith(month.slice(0, 7)))
      .sort((a, b) => b.date!.localeCompare(a.date!) || b.created_at.localeCompare(a.created_at))
  );
  const breakdown = $derived(Object.entries(summary.breakdown).sort((a, b) => b[1] - a[1]));
  const legacy = $derived(items.filter((i) => !i.details.budget_type && (!i.date || !isTransaction(i))));
  const tiles = [
    ['Income', 'income', 'income'],
    ['Spending', 'expense', 'spend']
  ] as const;

  /** Stretch a transient marker across old and new bounds without replacing focused controls. */
  async function slide(button: HTMLButtonElement, change: () => void) {
    const group = button.parentElement!;
    const old = group.querySelector('.is-active');
    if (old === button) return;
    const before = old?.getBoundingClientRect();
    change();
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    await tick();
    if (!button.isConnected) return;
    const after = button.getBoundingClientRect(),
      parent = group.getBoundingClientRect();
    const left = Math.min(before.left, after.left),
      right = Math.max(before.right, after.right);
    const marker = document.createElement('span');
    group.querySelector('.budget-pill-marker')?.remove();
    marker.setAttribute('aria-hidden', 'true');
    marker.className = 'budget-pill-marker';
    marker.style.top = after.top - parent.top + 'px';
    marker.style.height = after.height + 'px';
    group.appendChild(marker);
    group.classList.add('is-pill-moving');
    const frame = (x: number, width: number, offset: number) => ({
      left: x - parent.left + 'px',
      width: width + 'px',
      offset
    });
    const animation = marker.animate(
      [
        frame(before.left, before.width, 0),
        frame(left, right - left, 0.48),
        frame(after.left, after.width, 1)
      ],
      { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' }
    );
    animation.onfinish = animation.oncancel = () => {
      if (!marker.isConnected) return;
      group.classList.remove('is-pill-moving');
      marker.remove();
    };
  }
</script>

<div
  class="budget-dashboard"
  data-month={month.slice(0, 7)}
  data-net={summary.net}
  data-income={summary.income}
  data-expense={summary.expense}
>
  <div class="budget-month-nav">
    <button
      class="budget-button"
      aria-label="Previous budget month"
      onclick={() => (p.budgetMonth = monthAt(month, -1))}
    >
      ‹
    </button>
    <strong aria-live="polite">{monthLabel}</strong>
    <button
      class="budget-button"
      aria-label="Next budget month"
      onclick={() => (p.budgetMonth = monthAt(month, 1))}
    >
      ›
    </button>
  </div>
  <div class="budget-summary-grid">
    <button
      class="budget-summary budget-net budget-net-flip"
      aria-pressed={ui.flipped}
      aria-label={ui.flipped
        ? `Total net worth ${worthText}. Show monthly net.`
        : `Monthly net ${euro(summary.net)}. Show total net worth.`}
      onclick={() => (ui.flipped = !ui.flipped)}
    >
      <div class={['budget-net-flipper', { 'is-flipped': ui.flipped }]}>
        <div class="budget-net-face budget-net-front" aria-hidden={ui.flipped}>
          <span>Net</span>
          {#key month}<BudgetAmount value={summary.net} net={summary.net} />{/key}
          <small>{month.slice(0, 7) === p.today.slice(0, 7) ? 'This month' : monthLabel}</small>
        </div>
        <div class="budget-net-face budget-net-back" aria-hidden={!ui.flipped}>
          <span>Total net worth</span><strong>{worthText}</strong>
          <small>
            {current !== undefined
              ? 'As of today'
              : baseline?.date && baseline.date > p.today
                ? 'Starts ' + baseline.date
                : 'Set a starting value in Net worth'}
          </small>
        </div>
      </div>
    </button>
    {#each tiles as [label, key, style]}
      <div class={'budget-summary budget-' + style}>
        <span>{label}</span>
        {#key month}<BudgetAmount value={summary[key]} net={summary.net} />{/key}
      </div>
    {/each}
  </div>
  <div class="budget-grid">
    <section class="budget-panel budget-flow-panel">
      <div class="budget-panel-head">
        <div class="budget-chart-switch" role="group" aria-label="Budget chart view">
          {#each [true, false] as worth}
            <button
              class={['budget-chart-switch-button', { 'is-active': ui.worth === worth }]}
              aria-pressed={ui.worth === worth}
              onclick={(e) => slide(e.currentTarget, () => (ui.worth = worth))}
            >
              {worth ? 'Net worth' : 'Monthly flow'}
            </button>
          {/each}
        </div>
        {#if !ui.worth}
          <div class="budget-range-controls" role="group" aria-label="Monthly flow time range">
            {#each [3, 6, 12] as range}
              <button
                class={['budget-range-button', { 'is-active': p.budgetRange === range }]}
                aria-pressed={p.budgetRange === range}
                aria-label={'Show ' + range + ' months'}
                onclick={(e) => slide(e.currentTarget, () => (p.budgetRange = range))}
              >
                {range}
              </button>
            {/each}
          </div>
        {/if}
      </div>
      <div class="budget-chart-body">
        <div
          class={['budget-chart-pane budget-flow-pane', { 'is-inactive': ui.worth }]}
          aria-hidden={ui.worth}
          inert={ui.worth}
        >
          <BudgetFlow {transactions} {month} />
        </div>
        <div
          class={['budget-chart-pane', { 'is-inactive': !ui.worth }]}
          aria-hidden={!ui.worth}
          inert={!ui.worth}
        >
          <BudgetWorth {transactions} {month} {baseline} />
        </div>
      </div>
    </section>
    <BudgetCards {cards} />
    <section class="budget-panel budget-recent-panel">
      <div class="budget-panel-head">
        <div>
          <h3>Recent transactions</h3>
          <p class="budget-muted">{monthLabel}</p>
        </div>
      </div>
      <div id="budget-recent-content" class="budget-recent-content">
        {#each recent.slice(0, recentExpanded ? undefined : 3) as i (i.id)}
          <div class="budget-transaction">
            <div>
              <strong>{i.title}</strong><small class="budget-muted">
                {i.date} · {i.details.budget_type === 'card_entry'
                  ? i.details.card_name +
                    (i.details.direction === 'transfer' ? ' · Transfer' : ' · Expense')
                  : categoryLabel(i.details.category)}
              </small>
            </div>
            <strong class={{ 'budget-positive': i.details.direction === 'income' }}>
              {i.details.direction === 'income'
                ? '+'
                : i.details.direction === 'expense'
                  ? '−'
                  : ''}{euro(cents(i.details.amount, !i.details.budget_type)!)}
            </strong>
            {#if i.details.budget_type !== 'card_entry'}<button
                class="budget-link"
                onclick={() => p.edit(i)}
              >
                Edit
              </button>{/if}
          </div>
        {:else}<p class="budget-empty">No transactions for this month.</p>{/each}
      </div>
      {#if recent.length > 3}
        <button
          class="budget-button budget-category-toggle"
          aria-controls="budget-recent-content"
          aria-expanded={recentExpanded}
          aria-label={(recentExpanded ? 'Show less' : 'Show all') + ' recent transactions'}
          onclick={() => (recentExpanded = !recentExpanded)}
        >
          {recentExpanded ? 'Show less' : 'Show all'}
        </button>
      {/if}
    </section>
    <section class="budget-panel">
      <div class="budget-panel-head"><div><h3>Spending categories</h3></div></div>
      {#each breakdown.slice(0, ui.expanded ? undefined : 3) as [key, amount] (key)}
        <div class="budget-category">
          <div class="budget-category-line">
            <strong>{categoryLabel(key)}</strong><span>{euro(amount)}</span>
          </div>
          <div class="budget-progress">
            <div
              class="budget-progress-fill"
              style:width={(amount / (summary.expense || 1)) * 100 + '%'}
            ></div>
          </div>
        </div>
      {:else}<p class="budget-empty">No spending to categorise yet.</p>{/each}
      {#if breakdown.length > 3}
        <button
          class="budget-button budget-category-toggle"
          aria-expanded={ui.expanded}
          onclick={() => (ui.expanded = !ui.expanded)}
        >
          {ui.expanded ? 'Show less' : 'Show all'}
        </button>
      {/if}
    </section>
  </div>
  {#if legacy.length}
    <section class="budget-panel">
      <div class="budget-panel-head">
        <div>
          <h3>Other budget entries</h3>
          <p class="budget-muted">Older or undated entries are not included in monthly totals.</p>
        </div>
      </div>
      {#each legacy as i (i.id)}
        <div class="budget-transaction">
          <strong>{i.title}</strong><button class="budget-link" onclick={() => p.edit(i)}>Edit</button>
        </div>
      {/each}
    </section>
  {/if}
</div>
