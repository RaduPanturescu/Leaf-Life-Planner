<script lang="ts">
  import { tick } from 'svelte';
  import { planner } from './planner.svelte';
  import { monthAt, day, euro, isTransaction, shift } from './domain';
  import { worthSeries } from './budget';
  import Odometer from './Odometer.svelte';
  const p = planner();
  let { openTasks }: { openTasks: () => void } = $props();
  const monthly = $derived.by(() => {
    const first = monthAt(p.month);
    const ids = new Set<string>();
    const length = day(shift(monthAt(first, 1), -1)).getDate();
    for (let i = 0; i < length; i++) for (const r of p.entries(shift(first, i))) ids.add(r.item.id);
    return ids.size;
  });
  const open = $derived(p.data.items.filter((i) => i.kind === 'todo' && !i.completed));
  const baseline = $derived(
    p.data.items.find((i) => i.kind === 'budget' && i.details.budget_type === 'net_worth')
  );
  const currentWorth = $derived(
    worthSeries(p.data.items.filter(isTransaction), baseline, baseline?.date ?? p.today, p.today).at(-1)
      ?.value
  );
  async function jump() {
    const only = open.length === 1 ? open[0].id : null;
    openTasks();
    if (only) {
      await tick();
      const row = document.querySelector<HTMLElement>('[data-todo-id="' + CSS.escape(only) + '"]');
      row?.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
      });
      row?.querySelector<HTMLButtonElement>('.todo-check')?.focus({ preventScroll: true });
    }
  }
</script>

<div class="stats" id="overview-stats" aria-label="Overview summary">
  <div class="stat">
    <strong id="stat-month">
      <Odometer value={monthly} />
      {monthly === 1 ? 'Event' : 'Events'}
    </strong><span>this month</span>
  </div>
  <button type="button" class="stat stat-link" id="open-tasks" onclick={jump}>
    <strong id="stat-todo">
      <Odometer value={open.length} />
      {open.length === 1 ? 'Task' : 'Tasks'}
    </strong><span>Open</span>
  </button>
  <div class="stat">
    <strong id="stat-worth">
      {currentWorth === undefined ? (baseline ? 'Not available yet' : 'Not set') : euro(currentWorth)}
    </strong><span>Total net worth</span>
  </div>
</div>
