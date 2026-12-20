<script lang="ts">
  import { ChevronLeft, ChevronRight, Palette, Plus } from '@lucide/svelte';
  import { planner } from './planner.svelte';
  import { calendarEntries, day, dayKey, formatDate, monthAt, shift } from './domain';
  import Entry from './Entry.svelte';
  import type { Item } from './model';
  const p = planner();
  let first = $derived(monthAt(p.month));
  let offset = $derived((day(first).getDay() + 6) % 7);
  let cells = $derived.by(() => {
    const last = day(shift(monthAt(first, 1), -1)).getDate();
    return Array.from({ length: Math.ceil((last + offset) / 7) * 7 }, (_, i) => {
      const date = shift(first, i - offset);
      return {
        date,
        rows: calendarEntries(p.data.items, date),
        outside: i < offset || i >= offset + last
      };
    });
  });
  let selected = $derived(calendarEntries(p.data.items, p.selected));
  let monthly = $derived(
    new Set(cells.filter((c) => !c.outside).flatMap((c) => c.rows.map((r) => r.item.id))).size
  );
  let soon = $derived(
    new Set(
      Array.from({ length: 8 }, (_, i) => calendarEntries(p.data.items, shift(p.today, i)))
        .flat()
        .filter((r) => !r.item.completed)
        .map((r) => r.item.id)
    ).size
  );
  let colors = $state({ ...p.data.user.colors });
  let dayPanel: HTMLElement;
  let colorDialog: HTMLDialogElement;
  function color(i: Item) {
    return ['event', 'anniversary'].includes(i.kind)
      ? 'var(--event)'
      : ['todo', 'shopping'].includes(i.kind)
        ? 'var(--todo)'
        : 'var(--admin)';
  }
  function select(date: string) {
    p.selected = date;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce)
      dayPanel.animate(
        [
          { opacity: 0.55, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' }
        ],
        { duration: 180 }
      );
    if (innerWidth <= 1120) dayPanel.scrollIntoView({ behavior: reduce ? 'instant' : 'smooth' });
  }
</script>

<div class="stats">
  <div><small>This month</small><strong>{monthly}</strong></div>
  <div>
    <small>Open tasks</small><strong>
      {p.data.items.filter((i) => i.kind === 'todo' && !i.completed).length}
    </strong>
  </div>
  <div><small>Next 7 days</small><strong>{soon}</strong></div>
</div>
<div class="overview">
  <section class="panel calendar">
    <div class="row wrap">
      <h2>{formatDate(first, { month: 'long', year: 'numeric' })}</h2>
      <div class="row push controls">
        <button
          class="icon"
          aria-label="Calendar colours"
          onclick={() => {
            colors = { ...p.data.user.colors };
            colorDialog.showModal();
          }}
        >
          <Palette size={17} />
        </button>
        <button class="soft" onclick={() => (p.month = p.selected = p.today)}>Today</button>
        <button class="icon" aria-label="Previous month" onclick={() => (p.month = monthAt(first, -1))}>
          <ChevronLeft size={18} />
        </button>
        <button class="icon" aria-label="Next month" onclick={() => (p.month = monthAt(first, 1))}>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
    <div class="grid">
      {#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as label}<small>{label}</small>{/each}
      {#each cells as cell (cell.date)}
        <div
          class={['cell', { outside: cell.outside, selected: cell.date === p.selected }]}
          role="group"
          aria-label={formatDate(cell.date)}
          ondragover={(e) => e.preventDefault()}
          ondrop={(e) => {
            e.preventDefault();
            p.move(e.dataTransfer?.getData('text/plain') || '', cell.date);
          }}
        >
          <button
            class="number"
            aria-pressed={p.selected === cell.date}
            aria-label={formatDate(cell.date)}
            onclick={() => select(cell.date)}
          >
            <span class={{ today: cell.date === p.today }}>{day(cell.date).getDate()}</span>
          </button>
          {#each cell.rows.slice(0, 3) as r}
            <button
              style:--tone={color(r.item)}
              class={[
                'chip',
                {
                  done: r.item.completed,
                  urgent:
                    !r.item.completed && r.item.priority === 'high' && cell.date <= shift(p.today, 7)
                }
              ]}
              draggable={!r.derived}
              ondragstart={(e) => e.dataTransfer?.setData('text/plain', r.item.id)}
              onclick={() => p.edit(r.item)}
              title={r.title + ' · ' + r.item.priority}
              aria-label={r.title + ' · ' + r.item.priority + ' priority'}
            >
              {r.item.priority === 'high' ? '!! ' : r.item.priority === 'medium' ? '! ' : ''}{r.title}
            </button>
          {/each}
          {#if cell.rows.length > 3}<button class="more" onclick={() => select(cell.date)}>
              +{cell.rows.length - 3}
            </button>{/if}
        </div>
      {/each}
    </div>
    <div class="row wrap legend">
      <span style:--tone="var(--event)">Events</span><span style:--tone="var(--todo)">Tasks</span><span
        style:--tone="var(--admin)"
      >
        Life admin
      </span><small class="push">Drag to reschedule</small>
    </div>
  </section>
  <section class="panel day stack" bind:this={dayPanel}>
    <div>
      <p class="eyebrow">Day view</p>
      <h2>{p.selected === p.today ? 'Today' : formatDate(p.selected, { weekday: 'long' })}</h2>
      <small>{formatDate(p.selected)}</small>
    </div>
    {#each ['Tasks', 'Events'] as title}
      <section>
        <h3>{title}</h3>
        {#each selected.filter((r) => (r.item.kind === 'todo') === (title === 'Tasks')) as r}<Entry
            {...r}
          />{:else}<p class="empty">No {title.toLowerCase()} for this day.</p>{/each}
      </section>
    {/each}
    <button class="soft" onclick={() => p.create('event', p.selected)}>
      <Plus size={16} />Add to this day
    </button>
  </section>
</div>
<dialog bind:this={colorDialog}>
  <form
    class="stack"
    onsubmit={async (e) => {
      e.preventDefault();
      if (await p.act({ op: 'colors', colors: { ...colors } })) colorDialog.close();
    }}
  >
    <h2>Calendar colours</h2>
    <label>Events<input type="color" bind:value={colors.event} /></label>
    <label>Tasks and shopping<input type="color" bind:value={colors.todo} /></label>
    <label>Life admin<input type="color" bind:value={colors.admin} /></label>
    <div class="row">
      <button type="button" onclick={() => colorDialog.close()}>Cancel</button><button
        class="primary push"
      >
        Save colours
      </button>
    </div>
  </form>
</dialog>
