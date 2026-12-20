<script lang="ts">
  import Odometer from '$lib/Odometer.svelte';
  import { untrack } from 'svelte';
  import type { Details } from './model';
  import { loanTypes, costs, costFields, financed, loanEstimate } from './loans';
  import { euro, day } from './domain';
  let { details = $bindable() }: { details: Details } = $props();
  const inputs = [
    ['property_price', 'Property / purchase price (€)', 0.01, 1e12, 0.01],
    ['down_payment', 'Down payment (€)', 0, 1e12, 0.01],
    ['interest', 'Annual interest rate (%)', 0, 100, 0.001],
    ['years', 'Term (years)', 1, 100, 1],
    ['term_months', 'Additional term (months)', 0, 11, 1]
  ] as const;
  const showCosts = untrack(() =>
    costFields.some((key) => key !== 'extra_payment' && Number(details[key]) > 0)
  );
  const legacyShort = $derived(Number(details.years) < 1 && !details.term_months);
  const estimate = $derived(loanEstimate({ ...details, principal: String(financed(details)) }));
</script>

<label>
  Loan type<select bind:value={details.loan_type}>
    {#each Object.entries(loanTypes) as [key, label]}<option value={key}>{label}</option>{/each}
  </select>
</label>
{#each inputs as [key, label, min, max, step]}
  <label>
    {label}<input
      type="number"
      min={key === 'years' && legacyShort ? 0.01 : min}
      {max}
      step={key === 'years' && legacyShort ? 0.01 : step}
      required={key !== 'term_months' && key !== 'down_payment'}
      value={details[key] ?? ''}
      oninput={(e) => (details[key] = e.currentTarget.value)}
    />
  </label>
{/each}
<label>
  First payment date<input
    type="date"
    required
    value={details.first_payment_date}
    onchange={(e) => {
      const first = e.currentTarget.value;
      details.first_payment_date = first;
      if (first) details.payment_day = String(day(first).getDate());
    }}
  />
</label>
<label>
  Payment day each month<input
    type="number"
    min="1"
    max="31"
    step="1"
    required
    value={details.payment_day}
    oninput={(e) => (details.payment_day = e.currentTarget.value)}
  />
</label>
<label>
  Monthly extra principal (€)<input
    type="number"
    min="0"
    max="1000000000000"
    step="0.01"
    placeholder="0"
    value={details.extra_payment ?? ''}
    oninput={(e) => (details.extra_payment = e.currentTarget.value)}
  />
</label>
<label>
  Payments already made<input
    type="number"
    min="0"
    max="1200"
    step="1"
    placeholder="Estimate by date"
    value={details.payments_made ?? ''}
    oninput={(e) => (details.payments_made = e.currentTarget.value)}
  />
</label>
<details class="wide" open={showCosts}>
  <summary>Property costs &amp; rent</summary>
  <div class="fields">
    {#each costFields.filter((key) => key !== 'extra_payment') as key}
      <label>
        {costs[key]} (€)<input
          type="number"
          min="0"
          max="1000000000000"
          step="0.01"
          placeholder="0"
          value={details[key] ?? ''}
          oninput={(e) => (details[key] = e.currentTarget.value)}
        />
      </label>
    {/each}
  </div>
</details>
{#if estimate}
  <div class="wide row wrap estimate">
    <div>
      <small>Financed</small><strong><Odometer value={euro(estimate.principal * 100)} /></strong>
    </div>
    <div>
      <small>Monthly payment</small><strong>
        <Odometer value={euro(estimate.monthlyPayment * 100)} />
      </strong>
    </div>
    <div>
      <small>Monthly total</small><strong><Odometer value={euro(estimate.monthlyAllIn * 100)} /></strong>
    </div>
  </div>
{/if}

<style>
  summary {
    cursor: pointer;
    padding: 12px 0;
    border-block: 1px solid var(--line);
  }
  .fields {
    padding-top: 16px;
  }
  .estimate {
    background: var(--soft);
    border-radius: 8px;
    justify-content: space-between;
    padding: 14px;
  }
</style>
