<script lang="ts">
  import { ChevronLeft, ChevronRight, Shuffle } from '@lucide/svelte';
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
    Array.from({ length: 6 }, (_, i) => {
      const date = monthAt(month, i - 5);
      return { date, ...totals(items, date) };
    })
  );
  let max = $derived(Math.max(1, ...history.flatMap((h) => [h.income, h.expense, Math.abs(h.net)])));
  let old = $derived(
    items.filter((i) => i.details.budget_type !== 'card' && (!i.date || !isTransaction(i)))
  );
  const series = ['income', 'expense', 'net'] as const;
  let visible = $state({ income: true, expense: true, net: true });
  function cycle(n: number) {
    index = (index + n + cards.length) % cards.length;
  }
</script>

<div class="row wrap month">
  <button
    class="icon"
    aria-label="Previous budget month"
    onclick={() => (p.budgetMonth = monthAt(month, -1))}
  >
    <ChevronLeft />
  </button>
  <h2>{formatDate(month, { month: 'long', year: 'numeric' })}</h2>
  <button
    class="icon"
    aria-label="Next budget month"
    onclick={() => (p.budgetMonth = monthAt(month, 1))}
  >
    <ChevronRight />
  </button>
  <button
    aria-label="Add card"
    class="soft push"
    onclick={() => p.create('budget', null, undefined, true)}
  >
    + Add card
  </button>
</div>
<div class="stats">
  <div><small>Net</small><strong>{euro(summary.net)}</strong></div>
  <div><small>Income</small><strong>{euro(summary.income)}</strong></div>
  <div><small>Spending</small><strong>{euro(summary.expense)}</strong></div>
</div>
<div class="cards">
  <section class="panel">
    <h2>Monthly flow</h2>
    <div class="bars">
      {#each history as h}
        <div class="column" title={series.map((s) => s + ' ' + euro(h[s])).join(' · ')}>
          {#each series as s}<span class="sr">{s} {euro(h[s])}</span>
            {#if visible[s]}<i
                style:background={'var(--' + s + ')'}
                style:height={(Math.abs(h[s]) / max) * 50 + '%'}
                style:transform={h[s] < 0 ? 'translateY(100%)' : 'none'}
              ></i>{/if}
          {/each}
          <small>{formatDate(h.date, { month: 'short' })}</small>
        </div>
      {/each}
    </div>
    <div class="row wrap legend">
      {#each series as s}<button aria-pressed={visible[s]} onclick={() => (visible[s] = !visible[s])}>
          <span style:--tone={'var(--' + s + ')'}>
            {s === 'expense' ? 'Spending' : s === 'net' ? 'Net' : 'Income'}
          </span>
        </button>{/each}
    </div>
  </section>
  <section class="panel stack">
    <h2>Credit cards</h2>
    {#if current}
      <div
        class="credit"
        role="group"
        aria-label="Credit card"
        ontouchstart={(e) => (start = e.touches[0].clientX)}
        ontouchend={(e) => {
          const delta = e.changedTouches[0].clientX - start;
          if (Math.abs(delta) > 40) cycle(delta < 0 ? 1 : -1);
        }}
      >
        <strong>{current.title}</strong>
        <div>
          <small>Outstanding debt</small>
          <h2>{euro(debt)}</h2>
        </div>
        <span>Limit {euro(limit)} · Available {euro(Math.max(0, limit - debt))}</span>
      </div>
      <div class="row wrap">
        <button disabled={cards.length < 2} aria-label="Previous card" onclick={() => cycle(-1)}>
          ←
        </button>{(index % cards.length) + 1} / {cards.length}
        <button disabled={cards.length < 2} aria-label="Next card" onclick={() => cycle(1)}>→</button>
        <button
          disabled={cards.length < 2}
          aria-label="Shuffle cards"
          onclick={() => cycle(1 + Math.floor(Math.random() * (cards.length - 1)))}
        >
          <Shuffle size={16} />
        </button><button class="soft push" onclick={() => p.edit(current)}>Edit</button>
      </div>
    {:else}<p class="empty">Add a card to track debt and available credit manually.</p>{/if}
  </section>
  <section class="panel">
    <h2>Recent transactions</h2>
    {#each items
      .filter((i) => isTransaction(i) && i.date?.startsWith(month.slice(0, 7)))
      .sort((a, b) => b.date!.localeCompare(a.date!)) as i}
      <button class="entry row line" onclick={() => p.edit(i)}>
        <span>
          {i.title}<small>{formatDate(i.date!)} · {categories[i.details.category || 'other']}</small>
        </span><strong class="push">
          {i.details.direction === 'income' ? '+' : '−'}{euro(cents(i.details.amount, true)!)}
        </strong>
      </button>
    {:else}<p class="empty">No transactions this month.</p>{/each}
  </section>
  <section class="panel stack">
    <h2>Spending categories</h2>
    {#each Object.entries(summary.breakdown).sort((a, b) => b[1] - a[1]) as [key, value]}
      <div>
        <div class="row">
          {categories[key as keyof typeof categories]}<strong class="push">{euro(value)}</strong>
        </div>
        <progress max={summary.expense || 1} {value}></progress>
      </div>
    {:else}<p class="empty">No expenses this month.</p>{/each}
  </section>
</div>
{#if old.length}<section class="panel">
    <h2>Other budget entries</h2>
    {#each old as item}<Entry {item} />{/each}
  </section>{/if}
