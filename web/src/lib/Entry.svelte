<script lang="ts">
  import { planner } from './planner.svelte';
  import { formatDate, euro, payment } from './domain';
  import { labels, type Item } from './model';
  import { Check } from '@lucide/svelte';
  let {
    item,
    title,
    derived: projected = false
  }: { item: Item; title?: string; derived?: boolean } = $props();
  const p = planner();
  let d = $derived(item.details);
  let description = $derived(
    [
      labels[item.kind],
      d.time,
      d.location,
      d.list,
      d.quantity,
      d.dosage,
      d.doses_per_day && d.doses_per_day + ' times per day',
      d.activity_type,
      item.kind === 'loan' && payment(d) && euro(Math.round(payment(d)! * 100)) + ' / month',
      d.amount && euro(Math.round(+d.amount * 100)),
      item.date && !projected && formatDate(item.date)
    ]
      .filter(Boolean)
      .join(' · ')
  );
</script>

<div class={['entry row', { done: item.completed }]}>
  {#if !projected && item.kind !== 'anniversary' && !d.budget_type}
    <button
      disabled={p.busy}
      class="check"
      data-toggle={item.id}
      aria-label={(item.completed ? 'Mark incomplete ' : 'Mark complete ') + item.title}
      onclick={(e) => p.toggle(item, e.currentTarget, e.detail === 0)}
    >
      {#if item.completed}<Check size={16} />{/if}
    </button>
  {/if}
  <button class="copy" onclick={() => p.edit(item)}>
    <strong>{title || item.title}</strong><small>
      {description}
    </small>{#if d.activity_type && item.notes}<span>{item.notes}</span>{/if}
  </button>
  {#if item.priority !== 'medium'}<small class={{ danger: item.priority === 'high' }}>
      {item.priority}
    </small>{/if}
</div>
