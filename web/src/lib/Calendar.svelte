<script lang="ts">
  import { planner } from './planner.svelte';
  import { calendarEntries, day, formatDate, monthAt, shift } from './domain';
  import Entry from './Entry.svelte';
  import { defaultColors, type Colors } from './model';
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
  const palette = [
    ['event', 'Events'],
    ['todo', 'Tasks and shopping'],
    ['admin', 'Life admin']
  ] as const;
  let colors = $state<Colors>({ ...p.data.user.colors });
  let preview = $state(false);
  let tones = $derived(preview ? colors : p.data.user.colors);
  const valid = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
  let ready = $derived(Object.values(colors).every(valid));
  function tone(key: keyof Colors) {
    return valid(tones[key]) ? tones[key] : p.data.user.colors[key];
  }
  let dayPanel: HTMLElement;
  let colorDialog: HTMLDialogElement;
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
    if (innerWidth <= 1100) dayPanel.scrollIntoView({ behavior: reduce ? 'instant' : 'smooth' });
  }
</script>

<div class="stats">
  <div class="stat"><strong>{monthly}</strong><span>This month</span></div>
  <div class="stat">
    <strong>{p.data.items.filter((i) => i.kind === 'todo' && !i.completed).length}</strong><span>
      Open tasks
    </span>
  </div>
  <div class="stat"><strong>{soon}</strong><span>Next 7 days</span></div>
</div>
<div
  class="calendar-layout"
  style:--calendar-event={tone('event')}
  style:--calendar-todo={tone('todo')}
  style:--calendar-admin={tone('admin')}
>
  <section class="calendar-card">
    <div class="calendar-head">
      <div>
        <p class="eyebrow">CALENDAR</p>
        <h2>{formatDate(first, { month: 'long', year: 'numeric' })}</h2>
      </div>
      <div class="calendar-actions">
        <button
          id="colors-button"
          aria-label="Calendar colours"
          title="Calendar colours"
          onclick={() => {
            colors = { ...p.data.user.colors };
            preview = true;
            p.notice = '';
            colorDialog.showModal();
          }}
        >
          ◉
        </button>
        <button id="today-button" onclick={() => (p.month = p.selected = p.today)}>Today</button>
        <button class="icon" aria-label="Previous month" onclick={() => (p.month = monthAt(first, -1))}>
          ‹
        </button>
        <button class="icon" aria-label="Next month" onclick={() => (p.month = monthAt(first, 1))}>
          ›
        </button>
      </div>
    </div>
    <div class="weekdays">
      {#each ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as label}<span>{label}</span>{/each}
    </div>
    <div class="calendar-grid">
      {#each cells as cell (cell.date)}
        <div
          class={['calendar-day', { outside: cell.outside, selected: cell.date === p.selected }]}
          role="group"
          aria-label={formatDate(cell.date)}
          ondragover={(e) => e.preventDefault()}
          ondrop={(e) => {
            e.preventDefault();
            p.move(e.dataTransfer?.getData('text/plain') || '', cell.date);
          }}
        >
          <button
            class={['date-number', { 'is-today': cell.date === p.today }]}
            aria-pressed={p.selected === cell.date}
            aria-label={formatDate(cell.date)}
            onclick={() => select(cell.date)}
          >
            {day(cell.date).getDate()}
          </button>
          {#each cell.rows.slice(0, 3) as r}
            <button
              class={[
                'calendar-entry chip',
                r.item.kind,
                'priority-' + r.item.priority,
                {
                  done: r.item.completed,
                  imminent:
                    !r.item.completed && r.item.priority === 'high' && cell.date <= shift(p.today, 7)
                }
              ]}
              draggable={!r.derived}
              ondragstart={(e) => e.dataTransfer?.setData('text/plain', r.item.id)}
              onclick={() => p.edit(r.item)}
              title={r.title + ' · ' + r.item.priority}
              aria-label={r.title + ' · ' + r.item.priority + ' priority'}
            >
              <span class="priority-mark">
                {r.item.priority === 'high' ? '!!' : r.item.priority === 'medium' ? '!' : '·'}
              </span>{r.title}
            </button>
          {/each}
          {#if cell.rows.length > 3}<button class="more-items" onclick={() => select(cell.date)}>
              + {cell.rows.length - 3} more
            </button>{/if}
        </div>
      {/each}
    </div>
    <div class="calendar-footer">
      <span><i class="legend-dot"></i> Events</span><span>
        <i class="legend-dot task-dot"></i> Tasks
      </span><span><i class="legend-dot admin-dot"></i> Life admin</span><span class="drag-hint">
        Drag to reschedule
      </span>
    </div>
  </section>
  <aside class="right-column">
    <section class="side-card day-card" bind:this={dayPanel}>
      <div class="side-heading">
        <p class="eyebrow">DAY VIEW</p>
        <h3>{p.selected === p.today ? 'Today' : formatDate(p.selected, { weekday: 'long' })}</h3>
      </div>
      <p class="muted day-subtitle">
        {formatDate(p.selected, { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      <div>
        {#each ['Tasks', 'Events'] as title}
          <section class="day-section">
            <h4 class="day-section-title">{title}</h4>
            {#each selected.filter((r) => (r.item.kind === 'todo') === (title === 'Tasks')) as r}<Entry
                {...r}
              />{:else}<p class="day-section-empty">No {title.toLowerCase()} for this day.</p>{/each}
          </section>
        {/each}
      </div>
      <button class="add-day" aria-label="Add to this day" onclick={() => p.create('event', p.selected)}>
        ＋ <span>Add to this day</span>
      </button>
    </section>
  </aside>
</div>
<dialog
  aria-labelledby="palette-heading"
  bind:this={colorDialog}
  onclose={() => (preview = false)}
  oncancel={(e) => {
    if (p.busy) e.preventDefault();
  }}
>
  <form
    class="stack"
    onsubmit={async (e) => {
      e.preventDefault();
      if (ready && !p.busy && (await p.act({ op: 'colors', colors: { ...colors } })))
        colorDialog.close();
    }}
  >
    <h2 id="palette-heading">Calendar colours</h2>
    {#each palette as [key, label]}
      <div class="picker">
        <label for={'color-' + key}>{label}</label>
        <input
          type="color"
          id={'color-' + key}
          value={tone(key)}
          disabled={p.busy}
          oninput={(e) => (colors[key] = e.currentTarget.value)}
          onchange={(e) => (colors[key] = e.currentTarget.value)}
        />
        <input
          aria-label={label + ' hex'}
          bind:value={colors[key]}
          maxlength={7}
          disabled={p.busy}
          aria-invalid={!valid(colors[key])}
          spellcheck={false}
        />
      </div>
    {/each}
    {#if !ready}<small role="alert">Use a six-digit colour such as #3072b5.</small>{/if}
    {#if p.notice}<small role="alert">{p.notice}</small>{/if}
    <div class="row wrap">
      <button
        class="soft"
        type="button"
        disabled={p.busy}
        onclick={() => (colors = { ...defaultColors })}
      >
        Reset colours
      </button>
      <button class="secondary push" type="button" disabled={p.busy} onclick={() => colorDialog.close()}>
        Cancel
      </button><button class="primary" disabled={!ready || p.busy}> Save colours </button>
    </div>
  </form>
</dialog>

<style>
  .picker {
    display: grid;
    grid-template-columns: 1fr 56px 102px;
    gap: 10px;
    align-items: center;
  }
  .picker input {
    margin-top: 0;
  }
  .picker input[type='color'] {
    cursor: pointer;
  }
  .picker input:not([type='color']) {
    font-family: monospace;
    font-size: 0.95rem;
  }
</style>
