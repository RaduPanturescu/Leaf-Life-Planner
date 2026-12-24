<script lang="ts">
  import { planner, taskCompletionState } from './planner.svelte';
  import { formatDate } from './domain';
  import type { TaskSlot } from './ongoing';
  import { defaultColors, labels, type Item } from './model';
  let {
    item,
    title,
    derived: projected = false,
    date,
    birthday = false,
    inDrawer = false,
    slot,
    number,
    total
  }: { item: Item; title?: string; derived?: boolean; date?: string; birthday?: boolean; inDrawer?: boolean; slot?: TaskSlot; number?: number; total?: number } = $props();
  const p = planner();
  const daily = $derived(p.view === 'calendar');
  const todo = $derived(item.kind === 'todo');
  const completion = $derived(taskCompletionState(item, date ?? (daily ? p.selected : p.today), slot?.id));
  const name = $derived(item.title + (number ? ` occurrence ${number} of ${total}` : slot ? ' scheduled occurrence' : ''));
  const checkable = $derived(
    !projected && !['event', 'anniversary', 'medication'].includes(item.kind) && !item.details.budget_type
  );
  const description = $derived.by(() => {
    if (todo)
      return [
        item.date &&
          formatDate(item.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        !daily && item.completed && 'Completed'
      ]
        .filter(Boolean)
        .join(' · ');
    if (daily) return formatDate(date ?? p.selected);
    return [
      labels[item.kind],
      item.date && formatDate(item.date),
      item.details.doses_per_day && item.details.doses_per_day + ' times per day'
    ]
      .filter(Boolean)
      .join(' · ');
  });
</script>

<div
  class={[
    daily ? 'day-entry' : 'list-entry',
    {
      'todo-row': todo,
      'todo-done': todo && completion.completed,
      'item-done': !todo && item.kind !== 'event' && !projected && item.completed,
      'anniversary-drawer-entry': inDrawer && (birthday || item.kind === 'anniversary')
    }
  ]}
  data-feed-skip={daily && item.kind === 'shopping' ? '' : undefined}
  data-todo-id={todo ? item.id : undefined}
  data-item-id={!todo ? item.id : undefined}
>
  {#if checkable}
    <button
      type="button"
      class={[todo ? 'todo-check' : 'check', { checked: completion.completed }]}
      disabled={p.busy || completion.disabled}
      title={completion.reason}
      data-toggle={item.id}
      data-slot-toggle={slot?.id}
      aria-label={(completion.completed ? 'Mark incomplete ' : 'Mark complete ') + name}
      aria-pressed={completion.completed}
      onclick={(e) => p.toggle(item, e.currentTarget, e.detail === 0, date ?? (daily ? p.selected : p.today), slot?.id)}
    >
      {completion.completed && (todo || !daily) ? '✓' : ''}
    </button>
  {:else if daily}
    <span class="day-check-spacer" aria-hidden="true">{inDrawer && (birthday || item.kind === 'anniversary') ? '🎂' : ''}</span>
  {/if}
  <button
    type="button"
    class={[
      'item-content',
      {
        'todo-content': todo,
        'custom-task': !daily && todo && p.data.user.colors.todo !== defaultColors.todo
      }
    ]}
    aria-label={todo ? 'View ' + name : undefined}
    onclick={() => p.edit(item, { occurrenceDate: daily ? (date ?? p.selected) : p.today, occurrenceId: slot?.id })}
  >
    <strong>{title || item.title}{#if number} <span class="occurrence-number" aria-hidden="true">{number}/{total}</span>{/if}</strong>
    {#if description}<small>{description}</small>{/if}
  </button>
  {#if !birthday && item.kind !== 'event' && (!todo || (daily && !inDrawer)) && item.kind !== 'medication' && (!projected || item.kind !== 'budget') && (!daily || item.date || projected || todo)}
    <span class={['priority', item.priority]}>{item.priority} priority</span>
  {/if}
</div>

<style>
  .custom-task {
    border-left: 3px solid var(--calendar-todo);
    padding-left: 9px;
  }
</style>
