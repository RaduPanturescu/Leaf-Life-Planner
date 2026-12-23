<script lang="ts">
  import { planner } from './planner.svelte';
  import { formatDate } from './domain';
  import { defaultColors, labels, type Item } from './model';
  let {
    item,
    title,
    derived: projected = false,
    date,
    birthday = false,
    inDrawer = false
  }: { item: Item; title?: string; derived?: boolean; date?: string; birthday?: boolean; inDrawer?: boolean } = $props();
  const p = planner();
  const daily = $derived(p.view === 'calendar');
  const todo = $derived(item.kind === 'todo');
  const checkable = $derived(
    !projected && !['anniversary', 'medication'].includes(item.kind) && !item.details.budget_type
  );
  const description = $derived.by(() => {
    if (todo)
      return [
        item.date &&
          formatDate(item.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        !daily && item.details.list,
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
      'todo-done': todo && item.completed,
      'item-done': !todo && !projected && item.completed,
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
      class={[todo ? 'todo-check' : 'check', { checked: item.completed }]}
      disabled={p.busy}
      data-toggle={item.id}
      aria-label={(item.completed ? 'Mark incomplete ' : 'Mark complete ') + item.title}
      aria-pressed={item.completed}
      onclick={(e) => p.toggle(item, e.currentTarget, e.detail === 0)}
    >
      {item.completed && (todo || !daily) ? '✓' : ''}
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
    aria-label={todo ? 'View ' + item.title : undefined}
    onclick={() => p.edit(item)}
  >
    <strong>{title || item.title}</strong>
    {#if description}<small>{description}</small>{/if}
  </button>
  {#if !birthday && !todo && item.kind !== 'medication' && (!projected || item.kind !== 'budget') && (!daily || item.date || projected)}
    <span class={['priority', item.priority]}>{item.priority} priority</span>
  {/if}
</div>

<style>
  .custom-task {
    border-left: 3px solid var(--calendar-todo);
    padding-left: 9px;
  }
</style>
