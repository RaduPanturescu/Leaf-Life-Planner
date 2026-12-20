<script lang="ts">
  import { onDestroy } from 'svelte';
  import Odometer from '$lib/Odometer.svelte';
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
  // Capture on the chip so a short tap still opens the editor, even on touch screens.
  let start:
    { pointer: number; x: number; y: number; id: string; title: string; color: string } | undefined;
  let drag = $state.raw<{
    id: string;
    title: string;
    color: string;
    x: number;
    y: number;
    date?: string;
  }>();
  let suppressClick = false;
  function grab(e: PointerEvent & { currentTarget: HTMLButtonElement }, id: string, title: string) {
    if (!e.isPrimary || e.button !== 0 || start) return;
    suppressClick = false;
    start = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      id,
      title,
      color: getComputedStyle(e.currentTarget).borderLeftColor
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function target(e: PointerEvent) {
    return document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-day]')?.dataset
      .day;
  }
  let scrolling = 0;
  onDestroy(() => {
    if (scrolling) cancelAnimationFrame(scrolling);
  });
  // On a short screen the next week may be below the fold.
  function scrollAtEdge(e: PointerEvent) {
    cancelAnimationFrame(scrolling);
    if (!drag) return;
    const dy = e.clientY < 44 ? -8 : e.clientY > innerHeight - 44 ? 8 : 0;
    if (!dy) return;
    scrolling = requestAnimationFrame(() => {
      if (!drag) return;
      const before = scrollY;
      window.scrollBy({ top: dy, behavior: 'instant' });
      if (before === scrollY) return;
      drag = { ...drag, date: target(e) };
      scrollAtEdge(e);
    });
  }
  function carry(e: PointerEvent) {
    if (!start || e.pointerId !== start.pointer) return;
    const { id, title, color, x, y } = start;
    if (!drag && Math.hypot(e.clientX - x, e.clientY - y) < (e.pointerType === 'touch' ? 9 : 5)) return;
    suppressClick = true;
    drag = {
      id,
      title,
      color,
      x: Math.max(8, Math.min(innerWidth - 204, e.clientX - 98)),
      y: e.clientY < 90 ? e.clientY + 18 : e.clientY - 80,
      date: target(e)
    };
    scrollAtEdge(e);
  }
  function cancel() {
    cancelAnimationFrame(scrolling);
    start = undefined;
    drag = undefined;
  }
  function drop(e: PointerEvent) {
    if (e.pointerId !== start?.pointer) return;
    const destination = target(e);
    if (drag && destination) p.move(drag.id, destination);
    // Browsers can suppress the synthetic click immediately after a touch drag.
    if (!drag && e.pointerType === 'touch' && start) {
      suppressClick = true;
      const item = p.data.items.find((i) => i.id === start?.id);
      if (item) p.edit(item);
    }
    cancel();
  }
</script>

<svelte:window
  onpointermove={carry}
  onpointerup={drop}
  onpointercancel={(e) => {
    if (e.pointerId === start?.pointer) cancel();
  }}
  onblur={cancel}
  onkeydown={(e) => {
    if (e.key === 'Escape') cancel();
  }}
/>
{#if drag}
  <div
    class="drag-preview"
    aria-hidden="true"
    style:border-left-color={drag.color}
    style:transform={'translate3d(' + drag.x + 'px,' + drag.y + 'px,0)'}
  >
    <strong>{drag.title}</strong>
    <small>{drag.date ? formatDate(drag.date) : 'Drop on a date'}</small>
  </div>
{/if}

<div class="stats">
  <div class="stat"><strong><Odometer value={monthly} /></strong><span>This month</span></div>
  <div class="stat">
    <strong>
      <Odometer value={p.data.items.filter((i) => i.kind === 'todo' && !i.completed).length} />
    </strong><span> Open tasks </span>
  </div>
  <div class="stat"><strong><Odometer value={soon} /></strong><span>Next 7 days</span></div>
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
          class={[
            'calendar-day',
            {
              outside: cell.outside,
              selected: cell.date === p.selected,
              'drop-target': drag?.date === cell.date
            }
          ]}
          role="group"
          aria-label={formatDate(cell.date)}
          data-day={cell.date}
        >
          <button
            class={['date-number', { 'is-today': cell.date === p.today }]}
            aria-pressed={p.selected === cell.date}
            aria-label={formatDate(cell.date)}
            onclick={() => select(cell.date)}
          >
            {day(cell.date).getDate()}
          </button>
          {#each cell.rows.slice(0, 3) as r (r.item.id)}
            <button
              class={[
                'calendar-entry chip',
                r.item.kind,
                'priority-' + r.item.priority,
                {
                  done: r.item.completed,
                  movable: !r.derived,
                  lifted: drag?.id === r.item.id,
                  imminent:
                    !r.item.completed && r.item.priority === 'high' && cell.date <= shift(p.today, 7)
                }
              ]}
              onpointerdown={(e) => {
                if (!r.derived) grab(e, r.item.id, r.title);
              }}
              onlostpointercapture={(e) => {
                if (e.pointerId === start?.pointer) cancel();
              }}
              onclick={(e) => {
                if (r.derived || !e.detail || !suppressClick) p.edit(r.item);
              }}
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
  .movable {
    touch-action: none;
    user-select: none;
    -webkit-touch-callout: none;
  }
  .chip:not(.movable) {
    cursor: pointer;
  }
  .chip.lifted {
    opacity: 0.32;
    cursor: grabbing;
  }
  .calendar-day.drop-target {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .drag-preview {
    position: fixed;
    z-index: 40;
    left: 0;
    top: 0;
    width: min(196px, calc(100vw - 16px));
    display: grid;
    gap: 4px;
    padding: 11px 14px;
    pointer-events: none;
    user-select: none;
    background: white;
    border: 1px solid var(--line);
    border-left-width: 4px;
    box-shadow:
      0 12px 30px #0003,
      0 2px 6px #0001;
    border-radius: 9px;
    font-size: 13px;
  }
  :global([data-theme='dark']) .drag-preview {
    background: var(--soft);
  }
  .drag-preview strong {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .drag-preview small {
    color: var(--sub);
  }
  @media (prefers-reduced-motion: no-preference) {
    .drag-preview {
      animation: lift 0.13s ease-out;
    }
    @keyframes lift {
      from {
        opacity: 0.85;
        scale: 0.96;
      }
    }
  }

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
