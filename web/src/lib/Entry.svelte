<script lang="ts">
  import { planner } from './planner.svelte';
  import { formatDate, euro, payment } from './domain';
  import { defaultColors, labels, type Item } from './model';

  let {
    item,
    title,
    derived: projected = false
  }: { item: Item; title?: string; derived?: boolean } = $props();
  const p = planner();
  let d = $derived(item.details);
  const todo = $derived(item.kind === 'todo');
  const shopping = $derived(p.view === 'shopping');
  const daily = $derived(p.view === 'calendar');
  let description = $derived(
    (todo
      ? [
          item.date &&
            formatDate(item.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
          d.list,
          item.completed ? 'Completed' : ''
        ]
      : [
          item.kind === 'event' ? 'Event' : labels[item.kind],
          item.date && !projected && formatDate(item.date),
          d.time,
          d.location,
          d.dosage,
          d.doses_per_day && d.doses_per_day + ' times per day',
          d.activity_type,
          item.kind === 'loan' && payment(d) && euro(Math.round(payment(d)! * 100)) + ' / month',
          d.amount && euro(Math.round(+d.amount * 100))
        ]
    )
      .filter(Boolean)
      .join(' · ')
  );
</script>

<div
  class={[
    shopping ? 'shopping-line' : daily ? 'day-entry' : 'list-entry',
    { 'todo-row': todo, 'todo-done': todo && item.completed, crossed: shopping && item.completed }
  ]}
>
  {#if !projected && item.kind !== 'anniversary' && !d.budget_type}
    <button
      disabled={p.busy}
      class={[shopping ? 'shopping-toggle' : todo ? 'todo-check' : 'check', { checked: item.completed }]}
      data-toggle={item.id}
      aria-label={(item.completed ? 'Mark incomplete ' : 'Mark complete ') + item.title}
      onclick={(e) => p.toggle(item, e.currentTarget, e.detail === 0)}
    >
      {#if item.completed && !todo && (!daily || shopping)}✓{/if}
    </button>
  {:else if daily}<span class="day-check-spacer" aria-hidden="true"></span>{/if}
  <button
    class={[
      shopping ? 'shopping-edit' : 'item-content',
      'copy',
      {
        'todo-content': todo,
        'custom-task': !daily && (todo || shopping) && p.data.user.colors.todo !== defaultColors.todo
      }
    ]}
    onclick={() => p.edit(item)}
  >
    {#if shopping}<span class="shopping-name">{item.title}</span><small>{d.quantity || ''}</small>
    {:else}<strong>{title || item.title}</strong>{#if description}<small>{description}</small>{/if}
      {#if d.activity_type && item.notes}<span>{item.notes}</span>{/if}
    {/if}
  </button>
  {#if !todo && !shopping && (!daily || item.date || projected)}<span
      class={['priority', item.priority]}
    >
      {item.priority} priority
    </span>{/if}
</div>
