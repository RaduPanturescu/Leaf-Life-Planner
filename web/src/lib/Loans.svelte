<script lang="ts">
  import Odometer from '$lib/Odometer.svelte';
  import { planner } from './planner.svelte';
  import { loanCalculate, loanDefaults, loanTypes } from './loans';
  import { day, euro, formatDate } from './domain';
  import type { Item } from './model';
  const p = planner();
  let expanded = $state<Record<string, boolean>>({});
  const loans = $derived(
    p.data.items
      .filter((i) => i.kind === 'loan')
      .map((item) => {
        const d = loanDefaults(item, p.today);
        const c = loanCalculate(d, day(p.today));
        return { item, d, c, share: c ? (c.principal / c.totalRepaid) * 100 : 0 };
      })
  );
  const money = (euros: number) => euro(Math.round(euros * 100));
  function remove(item: Item) {
    if (confirm('Delete the analysis for “' + item.title + '”?')) p.act({ op: 'delete', id: item.id });
  }
</script>

{#snippet metric(label: string, value: string)}
  <div class="loan-metric"><small>{label}</small><strong><Odometer {value} /></strong></div>
{/snippet}
<div class="loan-dashboard">
  {#each loans as { item, d, c, share } (item.id)}
    <article class="loan-property" aria-label={item.title}>
      <header class="loan-property-head">
        <div>
          <p class="loan-kicker">{loanTypes[d.loan_type || 'mortgage']}</p>
          <h3>{item.title}</h3>
        </div>
        <div class="loan-property-actions">
          <button class="loan-button" onclick={() => p.edit(item)}>Edit</button><button
            disabled={p.busy}
            class="loan-button loan-delete"
            onclick={() => remove(item)}
          >
            Delete
          </button>
        </div>
      </header>
      {#if !c}
        <p class="notice">Incomplete details. Edit this loan to calculate payments.</p>
      {:else}
        <div class="loan-primary-layout">
          <section class="loan-analysis-panel loan-chart-panel">
            <h4>Principal vs. interest</h4>
            <div
              class="loan-donut"
              style:background={'conic-gradient(#25866f 0 ' + share + '%, #efad78 ' + share + '% 100%)'}
              aria-hidden="true"
            >
              <div class="loan-donut-center">
                <strong><Odometer value={share.toFixed(0)} />%</strong><small>principal</small>
              </div>
            </div>
            <div class="loan-analysis-legend">
              <div class="loan-legend-row">
                <span>Principal</span><strong><Odometer value={money(c.principal)} /></strong><small>
                  {share.toFixed(1)}%
                </small>
              </div>
              <div class="loan-legend-row">
                <span class="loan-legend-interest">Interest</span><strong>
                  <Odometer value={money(c.totalInterest)} />
                </strong><small>
                  {(100 - share).toFixed(1)}%
                </small>
              </div>
            </div>
          </section>
          <div class="loan-summary">
            {@render metric('Monthly payment', money(c.monthlyPayment))}
            {@render metric('Monthly total', money(c.monthlyAllIn))}
            {@render metric('Cash to close', money(c.cashToClose))}
            {@render metric('Loan-to-value', ((100 * c.principal) / c.propertyPrice).toFixed(1) + '%')}
          </div>
        </div>
        <details class="loan-collapsible">
          <summary>Monthly cost breakdown</summary>
          {#each Object.entries( { 'Principal & interest': c.basePayment, 'Extra principal': c.monthlyPayment - c.basePayment, 'Property tax': c.propertyTaxMonthly, 'Home insurance': c.insuranceMonthly, 'Mortgage insurance (PMI)': c.pmiMonthly, 'HOA fees': c.hoaMonthly, 'Maintenance reserve': c.maintenanceMonthly } ) as [label, value]}
            <div class="loan-cost-row">
              {label}<strong class="push"><Odometer value={money(value)} /></strong>
            </div>
          {/each}
          {#if c.monthlyRent > 0}<div class="loan-cost-row">
              Estimated rent minus monthly costs<strong class="push">
                <Odometer value={money(c.monthlyCashFlow)} />
              </strong>
            </div>{/if}
        </details>
        <section class="loan-progress-panel">
          <h4>Repayment progress</h4>
          <p class="loan-muted">
            <Odometer value={c.paymentsMade} /> of {c.schedule.length}
            {c.explicitPayments ? 'entered' : 'due'}
          </p>
          <progress max={100} value={c.progressPercent} aria-label="Principal repaid"></progress>
          <div class="loan-progress-metrics">
            {@render metric(
              'Principal paid · ' + c.progressPercent.toFixed(1) + '%',
              money(c.principalPaid)
            )}
            {@render metric('Balance', money(c.currentBalance))}
          </div>
          {#if !c.explicitPayments}<small>
              Assumes all due payments were made. Edit to set actual payments.
            </small>{/if}
        </section>
        <details class="loan-collapsible">
          <summary>Interest details</summary>
          <div class="loan-progress-metrics">
            {@render metric('Interest paid', money(c.interestPaid))}
            {@render metric('Total interest', money(c.totalInterest))}
            {@render metric('Remaining interest', money(c.totalInterest - c.interestPaid))}
          </div>
        </details>
        {#if c.monthlyRent > 0}
          <details class="loan-collapsible">
            <summary>Rental analysis</summary>
            <div class="loan-progress-metrics">
              {@render metric('Gross yield', c.grossYield.toFixed(2) + '%')}
              {@render metric('Operating yield', c.capRate.toFixed(2) + '%')}
              {@render metric('Annual cash flow', money(c.annualCashFlow))}
              {@render metric(
                'Cash-on-cash',
                c.cashOnCash === null ? '—' : c.cashOnCash.toFixed(2) + '%'
              )}
            </div>
          </details>
        {/if}
        <details class="loan-collapsible loan-schedule" bind:open={expanded[item.id]}>
          <summary>Payment schedule · {c.schedule.length}</summary>
          {#if expanded[item.id]}<div class="loan-schedule-wrap">
              <table aria-label={'Payment schedule for ' + item.title}>
                <thead>
                  <tr>
                    {#each ['#', 'Payment date', 'Status', 'Total due', 'Principal', 'Interest', 'Balance after payment'] as label}<th
                        scope="col"
                      >
                        {label}
                      </th>{/each}
                  </tr>
                </thead>
                <tbody>
                  {#each c.schedule as row}
                    <tr>
                      <td>{row.number}</td><td>{formatDate(row.dateKey)}</td>
                      <td>
                        {row.number <= c.paymentsMade
                          ? c.explicitPayments
                            ? 'Paid'
                            : 'Estimated paid'
                          : 'Upcoming'}
                      </td>
                      <td>{money(row.payment + c.recurringCosts)}</td><td>{money(row.principal)}</td><td>
                        {money(row.interest)}
                      </td><td>{money(row.balance)}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>{/if}
        </details>
        {#if item.notes}<p class="muted">{item.notes}</p>{/if}
      {/if}
    </article>
  {:else}
    <section class="loan-empty">
      <div class="loan-empty-icon">⌂</div>
      <h3>No loans yet</h3>
    </section>
  {/each}
  <p class="loan-disclaimer">Estimates only.</p>
</div>
