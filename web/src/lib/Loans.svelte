<script module lang="ts">
  import type { Planner } from './planner.svelte';
  type ChartMode = 'next' | 'full';
  const chartModes = new WeakMap<Planner, Map<string, ChartMode>>();
</script>

<script lang="ts">
  import { planner } from './planner.svelte';
  import { loanSummary, loanBaseline } from './loans';
  import { day, euro } from './domain';
  import Hold from './Hold.svelte';
  import Odometer from './Odometer.svelte';
  import LoanChart from './LoanChart.svelte';
  import LoanChartSwitch from './LoanChartSwitch.svelte';
  const p = planner();
  const prefs = chartModes.get(p) ?? new Map<string, ChartMode>();
  chartModes.set(p, prefs);
  let selected = $state<Record<string, ChartMode>>({});
  let expanded = $state<Record<string, boolean>>({});
  const items = $derived(p.data.items.filter((i) => i.kind === 'loan'));
  const dueToday = $derived(
    new Map(
      p.entries(p.today)
        .filter((entry) => entry.installment && !entry.completed)
        .map((entry) => [entry.item.id, entry])
    )
  );
  const money = (n: number) => euro(n * 100);
  // Reuse a single formatter across up to 1,211 monthly installments.
  const scheduleDate = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
  const columns = [
    '#',
    'Payment date',
    'Status',
    'Total due',
    'Principal',
    'Interest',
    'Balance after payment'
  ];
  const costs = [
    ['Principal & interest', 'monthlyPayment'],
    ['Property tax', 'propertyTaxMonthly'],
    ['Home insurance', 'insuranceMonthly'],
    ['Mortgage insurance (PMI)', 'pmiMonthly'],
    ['HOA fees', 'hoaMonthly'],
    ['Maintenance reserve', 'maintenanceMonthly']
  ] as const;

  function changeChart(id: string, mode: ChartMode) {
    selected[id] = mode;
    prefs.set(id, mode);
  }

  function info(details: HTMLDetailsElement) {
    function enter(event: PointerEvent) {
      if (event.pointerType === 'mouse') details.open = true;
    }
    function leave(event: PointerEvent) {
      if (event.pointerType === 'mouse') details.open = false;
    }
    function outside(event: PointerEvent) {
      if (!details.querySelector('summary')?.contains(event.target as Node)) details.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && details.open) {
        details.open = false;
        details.querySelector('summary')?.focus();
      }
    }
    details.addEventListener('pointerenter', enter);
    details.addEventListener('pointerleave', leave);
    details.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      details.removeEventListener('pointerenter', enter);
      details.removeEventListener('pointerleave', leave);
      details.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }
</script>

{#snippet metric(label: string, value: string, explanation = '', detail = '')}
  <div class="loan-metric">
    <span>{label}</span><strong><Odometer {value} /></strong>
    {#if detail}<small>{detail}</small>{/if}
    {#if explanation}
      <details class="loan-info" {@attach info}>
        <summary aria-label={'About ' + label}>i</summary>
        <p>{explanation}</p>
      </details>
    {/if}
  </div>
{/snippet}
<div class="loan-dashboard">
  {#each items as item (item.id)}
    {const c = $derived(loanSummary(item))}
    {const baseline = $derived(loanBaseline(item, p.today))}
    {const due = $derived(dueToday.get(item.id))}
    <article class="loan-property" aria-label={item.title}>
      {#if baseline}
        <h3>{item.title}</h3>
        <p class="loan-error">
          Starting progress could not be saved, so installment status is hidden. Retry or reload if this
          loan changed elsewhere.
        </p>
        <button class="loan-button" onclick={() => p.update(item, { details: baseline! })}>
          Retry saving starting progress
        </button>
      {:else}
        <header class="loan-property-head">
          <div class="loan-property-identity">
            <div class="loan-property-name">
              <p class="loan-kicker">
                {(item.details.loan_type || 'mortgage').replace(/^./, (c) => c.toUpperCase())}
              </p>
              <h3>{item.title}</h3>
            </div>
            {#if c}
              <LoanChartSwitch
                mode={selected[item.id] ?? prefs.get(item.id) ?? 'full'}
                change={(mode) => changeChart(item.id, mode)}
              />
            {/if}
          </div>
          <div class="loan-property-actions">
            {#if due}
              <button
                type="button"
                class="loan-button loan-due"
                aria-label={'Review payment due today: ' + item.title}
                onclick={() => (p.loanPayment = due)}
              >
                Payment due today
              </button>
            {/if}
            <button class="loan-button" onclick={() => p.edit(item)}>Edit</button>
            <Hold
              label="delete"
              class="loan-delete"
              confirmation={'Delete the analysis for "' + item.title + '"? This cannot be undone.'}
              disabled={p.busy}
              action={() => p.act({ op: 'delete', id: item.id, version: item.updated_at })}
            />
          </div>
        </header>
        {#if !c}
          <p class="loan-error">Incomplete details. Edit to fix.</p>
        {:else}
          <div class="loan-primary-layout">
            <LoanChart analysis={c} mode={selected[item.id] ?? prefs.get(item.id) ?? 'full'} />
            <div class="loan-summary">
              {@render metric('Monthly payment', money(c.monthlyPayment))}
              {@render metric('Monthly total', money(c.monthlyAllIn))}
              {@render metric(
                'Cash to close',
                money(c.cashToClose),
                'The money you need upfront includes your down payment and closing costs.'
              )}
              {@render metric(
                'Loan-to-value',
                ((100 * c.principal) / c.propertyPrice).toFixed(1) + '%',
                'How much of the purchase price you borrow. For example, 80% means borrowing 80 out of every 100 euros.'
              )}
            </div>
          </div>
          <section class="loan-progress-panel">
            <h4>Repayment progress</h4>
            <p class="loan-muted"><Odometer value={c.paymentsMade} /> of {c.schedule.length} paid</p>
            <progress
              max={100}
              value={c.progressPercent}
              aria-label={c.progressPercent.toFixed(1) + ' percent of principal repaid'}
            ></progress>
            <div class="loan-progress-metrics loan-main-progress">
              {@render metric(
                'Principal paid',
                money(c.principalPaid),
                '',
                c.progressPercent.toFixed(1) + '%'
              )}
              {@render metric('Balance', money(c.currentBalance))}
            </div>
            <details class="loan-collapsible loan-interest-details">
              <summary>Interest details</summary>
              <div class="loan-progress-metrics">
                {@render metric('Interest paid', money(c.interestPaid))}
                {@render metric('Total interest', money(c.totalInterest))}
                {@render metric(
                  'Remaining interest',
                  money(Math.max(0, c.totalInterest - c.interestPaid))
                )}
              </div>
            </details>
            <p class="loan-muted">
              Complete installments in calendar order, or edit the paid count to correct progress.
            </p>
          </section>
          {#if (item.details.loan_type || 'mortgage') === 'mortgage'}
            <details class="loan-collapsible loan-cost-details">
              <summary>Monthly cost breakdown</summary>
              <section class="loan-costs">
                {#each costs as [label, key]}
                  <div class="loan-cost-row">
                    <span>{label}</span><strong><Odometer value={money(c[key])} /></strong>
                  </div>
                {/each}
                {#if c.monthlyRent > 0}
                  <div class="loan-rent-result">
                    <span>Estimated rent minus monthly costs</span><strong>
                      <Odometer value={money(c.monthlyCashFlow)} />
                    </strong>
                  </div>
                {/if}
              </section>
            </details>
          {/if}
          {#if c.monthlyRent > 0}
            <details class="loan-collapsible">
              <summary>Rental analysis</summary>
              <section class="loan-investment">
                <div class="loan-investment-metrics">
                  {@render metric(
                    'Gross yield',
                    c.grossYield.toFixed(2) + '%',
                    'A year of rent compared with the property price, before any costs are taken out.\n\nHigher is generally better, but this ignores costs.'
                  )}
                  {@render metric(
                    'Operating yield',
                    c.capRate.toFixed(2) + '%',
                    'A year of rent minus running costs, compared with the property price. Loan payments are not included.\n\nHigher is generally better, but it does not guarantee a profit.'
                  )}
                  {@render metric('Annual cash flow', money(c.annualCashFlow))}
                  {@render metric(
                    'Cash-on-cash',
                    c.cashOnCash.toFixed(2) + '%',
                    'The rent left after loan payments and running costs in a year, compared with the money you paid upfront. If you paid nothing upfront, this shows 0%.\n\nHigher is generally better. A negative value means you pay more than the rent brings in.'
                  )}
                </div>
              </section>
            </details>
          {/if}
          <details
            class="loan-collapsible loan-schedule"
            ontoggle={(e) => (expanded[item.id] = e.currentTarget.open)}
          >
            <summary>Payment schedule · {c.schedule.length}</summary>
            {#if expanded[item.id]}
              <div class="loan-schedule-wrap">
                <table>
                  <thead>
                    <tr>
                      {#each columns as column}<th scope="col">{column}</th>{/each}
                    </tr>
                  </thead>
                  <tbody>
                    {#each c.schedule as row}
                      <tr>
                        <td>{row.number}</td><td>{scheduleDate.format(day(row.dateKey))}</td>
                        <td>
                          {row.number <= c.paymentsMade
                            ? 'Paid'
                            : row.dateKey < p.today
                              ? 'Unpaid'
                              : 'Upcoming'}
                        </td>
                        <td>{money(row.payment + c.recurringCosts)}</td><td>{money(row.principal)}</td>
                        <td>{money(row.interest)}</td><td>{money(row.balance)}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}
          </details>
        {/if}
      {/if}
    </article>
  {:else}
    <section class="loan-empty">
      <div class="loan-empty-icon">⌂</div>
      <h3>No loans yet</h3>
    </section>
  {/each}
</div>

<style>
  .loan-metric :global(.odometer) {
    white-space: normal;
  }
</style>
