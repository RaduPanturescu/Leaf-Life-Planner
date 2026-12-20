<script lang="ts">
  import Odometer from '$lib/Odometer.svelte';
  import { Shuffle } from '@lucide/svelte';
  import { planner } from './planner.svelte';
  import { categories } from './model';
  import { cents, formatDate, isTransaction, monthAt, totals, euro } from './domain';
  import Entry from './Entry.svelte';
  const p = planner();
  let month = $derived(monthAt(p.budgetMonth)),
    index = $state(0),
    start = 0;
  let items = $derived(p.data.items.filter((i) => i.kind === 'budget'));
  let cards = $derived(items.filter((i) => i.details.budget_type === 'card'));
  let current = $derived(cards[index % cards.length]);
  let debt = $derived(cents(current?.details.debt) ?? 0),
    limit = $derived(cents(current?.details.limit) ?? 0);
  let summary = $derived(totals(items, month));
  let history = $derived(
    Array.from({ length: p.budgetRange }, (_, i) => {
      const date = monthAt(month, i - p.budgetRange + 1);
      const values = totals(items, date);
      const description =
        formatDate(date, { month: 'long', year: 'numeric' }) +
        ' · ' +
        series.map((s) => (s === 'expense' ? 'spending' : s) + ' ' + euro(values[s])).join(' · ');
      return { date, description, ...values };
    })
  );
  let max = $derived(Math.max(1, ...history.flatMap((h) => [h.income, h.expense, Math.abs(h.net)])));
  let hasFlow = $derived(history.some((h) => h.income || h.expense));
  let points = $derived(
    history.map((h, i) => ((i + 0.5) * 100) / history.length + ',' + (50 - (h.net / max) * 50)).join(' ')
  );
  let old = $derived(
    items.filter((i) => i.details.budget_type !== 'card' && (!i.date || !isTransaction(i)))
  );
  const bars = ['income', 'expense'] as const;
  const series = [...bars, 'net'] as const;
  let visible = $state({ income: true, expense: true, net: true });
  function cycle(n: number) {
    index = (index + n + cards.length) % cards.length;
  }
</script>

<div class="budget-dashboard">
  <div class="budget-intro">
    <div>
      <p class="budget-kicker">A personal overview of what comes in and goes out.</p>
      <h2>A clearer picture.</h2>
    </div>
    <div class="budget-actions">
      <button
        class="budget-button budget-primary"
        aria-label="Transaction"
        onclick={() => p.create('budget')}
      >
        + Add transaction
      </button>
      <button
        class="budget-button"
        aria-label="Add card"
        onclick={() => p.create('budget', null, undefined, true)}
      >
        + Add card
      </button>
    </div>
  </div>
  <div class="budget-month-nav">
    <button
      class="budget-button"
      aria-label="Previous budget month"
      onclick={() => (p.budgetMonth = monthAt(month, -1))}
    >
      ‹
    </button>
    <strong aria-live="polite">{formatDate(month, { month: 'long', year: 'numeric' })}</strong>
    <button
      class="budget-button"
      aria-label="Next budget month"
      onclick={() => (p.budgetMonth = monthAt(month, 1))}
    >
      ›
    </button>
  </div>
  <div class="budget-summary-grid">
    {#each Object.entries( { Net: summary.net, Income: summary.income, Spending: summary.expense } ) as [label, amount]}
      <div class={'budget-summary budget-' + label.toLowerCase()}>
        <span>{label}</span><strong><Odometer value={euro(amount)} /></strong><small>
          Selected month
        </small>
      </div>
    {/each}
  </div>
  <div class="budget-grid">
    <section class="budget-panel">
      <div class="budget-panel-head">
        <div>
          <h3>Monthly flow</h3>
          <p class="budget-muted">Income, spending, and net cash flow over {p.budgetRange} months</p>
        </div>
        <div class="budget-range-controls" role="group" aria-label="Monthly flow time range">
          {#each [3, 6, 12] as range}
            <button
              class={['budget-range-button', { 'is-active': p.budgetRange === range }]}
              aria-pressed={p.budgetRange === range}
              aria-label={'Show ' + range + ' months'}
              onclick={() => (p.budgetRange = range)}
            >
              {range}
            </button>
          {/each}
        </div>
      </div>
      <div
        class={['bars', { year: p.budgetRange === 12 }]}
        role="list"
        aria-label={'Monthly income, spending and net cash flow over ' + p.budgetRange + ' months'}
      >
        {#each history as h}
          <div class="column" role="listitem" aria-label={h.description} title={h.description}>
            {#each bars as s}
              {#if visible[s]}<i
                  style:background={'var(--' + s + ')'}
                  style:height={(h[s] / max) * 50 + '%'}
                ></i>{/if}
            {/each}
            {#if visible.net && hasFlow}<b style:top={50 - (h.net / max) * 50 + '%'}></b>{/if}
            <small>
              {formatDate(h.date, { month: 'short' }).slice(0, 3)}
              {#if p.budgetRange === 12}<br />{h.date.slice(2, 4)}{/if}
            </small>
          </div>
        {/each}
        {#if visible.net}
          <svg
            class={{ hidden: !hasFlow }}
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <polyline
              {points}
              fill="none"
              stroke="var(--net)"
              stroke-width="2"
              stroke-linejoin="round"
              vector-effect="non-scaling-stroke"
            />
          </svg>
        {/if}
      </div>
      <div class="budget-legend">
        {#each series as s}<button
            class={[
              'budget-legend-toggle',
              {
                'budget-legend-net': s === 'net',
                'budget-legend-spend': s === 'expense',
                'is-hidden': !visible[s]
              }
            ]}
            aria-pressed={visible[s]}
            onclick={() => (visible[s] = !visible[s])}
          >
            <span>
              {s === 'expense' ? 'Spending' : s === 'net' ? 'Net' : 'Income'}
            </span>
          </button>{/each}
      </div>
    </section>
    <section class="budget-panel">
      <div class="budget-panel-head">
        <div>
          <h3>Credit cards</h3>
          <p class="budget-muted">Manually tracked · no bank connection</p>
        </div>
      </div>
      {#if current}
        <div
          class="budget-credit-card"
          role="group"
          aria-label="Credit card"
          ontouchstart={(e) => (start = e.touches[0].clientX)}
          ontouchend={(e) => {
            const delta = e.changedTouches[0].clientX - start;
            if (Math.abs(delta) > 40) cycle(delta < 0 ? 1 : -1);
          }}
        >
          <span class="budget-card-label">CREDIT CARD · MANUAL</span><strong class="budget-card-name">
            {current.title}
          </strong><span>Outstanding debt</span><b class="budget-card-debt">
            <Odometer value={euro(debt)} />
          </b><small>
            Limit <Odometer value={euro(limit)} /> · Available <Odometer
              value={euro(Math.max(0, limit - debt))}
            />
          </small>
        </div>
        <div class="budget-card-actions">
          <button
            class="budget-button"
            disabled={cards.length < 2}
            aria-label="Previous card"
            onclick={() => cycle(-1)}
          >
            ←
          </button>{(index % cards.length) + 1} / {cards.length}
          <button
            class="budget-button"
            disabled={cards.length < 2}
            aria-label="Next card"
            onclick={() => cycle(1)}
          >
            →
          </button>
          <button
            class="budget-button"
            disabled={cards.length < 2}
            aria-label="Shuffle cards"
            onclick={() => cycle(1 + Math.floor(Math.random() * (cards.length - 1)))}
          >
            <Shuffle size={16} />
          </button><button class="budget-button" onclick={() => p.edit(current)}>Edit</button>
        </div>
      {:else}<p class="budget-empty">No cards yet. Add a card to track its debt and limit.</p>{/if}
    </section>
    <section class="budget-panel">
      <div class="budget-panel-head">
        <div>
          <h3>Recent transactions</h3>
          <p class="budget-muted">For the selected month</p>
        </div>
      </div>
      {#each items
        .filter((i) => isTransaction(i) && i.date?.startsWith(month.slice(0, 7)))
        .sort((a, b) => b.date!.localeCompare(a.date!)) as i (i.id)}
        <button class="budget-transaction" onclick={() => p.edit(i)}>
          <div>
            <strong>{i.title}</strong><small class="budget-muted">
              {formatDate(i.date!)} · {categories[i.details.category || 'other']}
            </small>
          </div>
          <strong class={{ 'budget-positive': i.details.direction === 'income' }}>
            {i.details.direction === 'income' ? '+' : '−'}<Odometer
              value={euro(cents(i.details.amount, true)!)}
            />
          </strong>
        </button>
      {:else}<p class="budget-empty">No transactions this month.</p>{/each}
    </section>
    <section class="budget-panel">
      <div class="budget-panel-head">
        <div>
          <h3>Spending categories</h3>
          <p class="budget-muted">Where your money went this month</p>
        </div>
      </div>
      {#each Object.entries(summary.breakdown).sort((a, b) => b[1] - a[1]) as [key, value] (key)}
        <div class="budget-category">
          <div class="budget-category-line">
            {categories[key as keyof typeof categories]}<strong class="push">
              <Odometer value={euro(value)} />
            </strong>
          </div>
          <div class="budget-progress">
            <div
              class="budget-progress-fill"
              style:width={(100 * value) / (summary.expense || 1) + '%'}
            ></div>
          </div>
        </div>
      {:else}<p class="budget-empty">No expenses this month.</p>{/each}
    </section>
  </div>
  {#if old.length}<section class="panel">
      <h2>Other budget entries</h2>
      {#each old as item}<Entry {item} />{/each}
    </section>{/if}
</div>
