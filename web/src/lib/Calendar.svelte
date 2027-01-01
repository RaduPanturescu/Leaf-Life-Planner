<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import LoanRow from './LoanRow.svelte';
  import Hold from './Hold.svelte';
  import { feed } from './motion';
  import { planner } from './planner.svelte';
  import { occurrenceCompleted, occurrenceGroup, completable, day, formatDate, monthAt, shift, type Occurrence } from './domain';
  import Entry from './Entry.svelte';
  import DayDrawer from './DayDrawer.svelte';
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
        rows: p.entries(date).filter((r) => p.filters[occurrenceGroup(r)]),
        outside: i < offset || i >= offset + last
      };
    });
  });
  const selected = $derived(p.entries(p.selected));
  const ongoing = $derived(p.data.items.filter((item) => item.kind === 'todo' && !item.date && !item.completed));
  const anniversaries = $derived(selected.filter((r) => occurrenceGroup(r) === 'anniversary'));
  const sections = $derived.by(() => {
    const tasks = { title: 'Tasks', entries: selected.filter((r) => r.item.kind === 'todo') };
    const events = { title: 'Events', entries: selected.filter((r) => r.item.kind !== 'todo' && occurrenceGroup(r) !== 'anniversary') };
    const ongoingSection: { title: string; entries: Occurrence[] } = {
      title: 'Ongoing tasks',
      entries: ongoing.map((item) => ({ item, date: p.selected, title: item.title, derived: false }))
    };
    return [
      ...(!tasks.entries.length && ongoing.length
        ? [ongoingSection, events, tasks]
        : [events, tasks, ongoingSection]),
      ...(anniversaries.length ? [{ title: '🎂 Anniversaries', entries: anniversaries }] : [])
    ];
  });
  let clearOpen = $state(false);
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  const clearPointers = new Set<number>();
  function closeClear() {
    clearTimeout(clearTimer);
    if (document.activeElement?.id === 'clear-month') document.getElementById('clear-day')?.focus();
    clearOpen = false;
  }
  function clearTouchEnd(e: PointerEvent) {
    if (!clearPointers.delete(e.pointerId) || clearPointers.size) return;
    clearTimeout(clearTimer);
    clearTimer = setTimeout(closeClear, 5000);
  }
  onDestroy(() => clearTimeout(clearTimer));
  function complete(month: boolean) {
    const from = month ? first : p.selected;
    const items = completable(p.data.items, from, month ? shift(monthAt(first, 1), -1) : from);
    if (!items.length) {
      p.notice =
        'No open items to complete for ' +
        formatDate(
          from,
          month ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' }
        ) +
        '.';
      return;
    }
    for (const i of items) {
      if (i.kind === 'todo' && !i.date) void p.completeScheduled(i, from, month ? shift(monthAt(first, 1), -1) : from);
      else void p.update(i, { completed: true });
    }
  }
  const palette = [
    ['event', 'Events'],
    ['todo', 'Tasks and shopping'],
    ['admin', 'Life admin'],
    ['anniversary', 'Anniversaries']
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
  let dayDrawerOpen = $state(false);
  let returnFocus: { element: HTMLButtonElement; date: string; more: boolean } | undefined;
  $effect(() => {
    if (dayDrawerOpen || !returnFocus) return;
    const saved = returnFocus;
    returnFocus = undefined;
    void tick().then(() => {
      if (dayDrawerOpen || document.querySelector('dialog[open]')) return;
      const target = saved.element.isConnected ? saved.element :
        document.querySelector<HTMLButtonElement>(`[data-day="${saved.date}"] ${saved.more ? '.more-items' : '.date-number'}`);
      target?.focus({ preventScroll: true });
    });
  });
  let swipe: { id: number; x: number; y: number; kind: 'month' | 'open' | 'close' } | undefined;
  let suppressSwipeClick = false;
  let swipeClickTimer: ReturnType<typeof setTimeout>;
  function swipeStart(e: TouchEvent) {
    suppressSwipeClick = false;
    if (e.touches.length !== 1 || !matchMedia('(max-width: 700px)').matches) {
      swipe = undefined;
      return;
    }
    const target = e.target;
    if (!(target instanceof Element)) return;
    const touch = e.touches[0];
    let kind: 'month' | 'open' | 'close' | undefined;
    const interactive = target.closest('button, a, input, textarea, select, [contenteditable]');
    if (dayDrawerOpen) {
      if (!interactive && target.closest('.day-drawer')) kind = 'close';
    } else if (!document.querySelector('dialog[open]') && !document.querySelector('.sidebar.open')) {
      if (!interactive && touch.clientX >= innerWidth - 24) kind = 'open';
      else if (touch.clientX > 24 && target.closest('.calendar-grid') && !target.closest('.calendar-entry, .more-items')) kind = 'month';
    }
    if (kind) swipe = { id: touch.identifier, x: touch.clientX, y: touch.clientY, kind };
  }
  function swipeEnd(e: TouchEvent) {
    const start = swipe;
    swipe = undefined;
    if (!start || e.touches.length) return;
    const touch = Array.from(e.changedTouches).find((t) => t.identifier === start.id);
    if (!touch) return;
    const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    if (start.kind === 'month') {
      p.month = monthAt(first, dx < 0 ? 1 : -1);
      suppressSwipeClick = true;
      clearTimeout(swipeClickTimer);
      swipeClickTimer = setTimeout(() => (suppressSwipeClick = false), 500);
    } else if (start.kind === 'open' && dx < 0) dayDrawerOpen = true;
    else if (start.kind === 'close' && dx > 0)
      document.querySelector<HTMLButtonElement>('.day-drawer [aria-label="Close day details"]')?.click();
  }
  onDestroy(() => clearTimeout(swipeClickTimer));
  function select(date: string, trigger: HTMLButtonElement) {
    returnFocus = { element: trigger, date, more: trigger.classList.contains('more-items') };
    p.selected = date;
    dayDrawerOpen = true;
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
  ontouchstart={swipeStart}
  ontouchend={swipeEnd}
  ontouchcancel={() => (swipe = undefined)}
  onclickcapture={(e) => {
    if (suppressSwipeClick && e.detail && e.target instanceof Element && e.target.closest('.calendar-grid')) {
      e.preventDefault();
      e.stopPropagation();
      suppressSwipeClick = false;
    }
  }}
  onpointermove={carry}
  onpointerup={drop}
  onpointercancel={(e) => {
    if (e.pointerId === start?.pointer) cancel();
  }}
  onblur={cancel}
  onkeydown={(e) => {
    if (e.target instanceof Element && e.target.closest('.calendar-clear-controls'))
      clearTimeout(clearTimer);
    if (e.key === 'Escape') {
      cancel();
      if (clearOpen && e.target instanceof Element && e.target.closest('.calendar-clear-controls')) {
        document.getElementById('clear-day')?.focus();
        closeClear();
      }
    }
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

<div
  class="calendar-layout"
  style:--calendar-anniversary={tone('anniversary')}
  style:--calendar-event={tone('event')}
  style:--calendar-todo={tone('todo')}
  style:--calendar-admin={tone('admin')}
>
  <section class="calendar-card">
    <div class="calendar-head">
      <div>
        <h2 id="month-title">{formatDate(first, { month: 'long', year: 'numeric' })}</h2>
        <p class="eyebrow">CALENDAR</p>
      </div>
      <div class="calendar-actions">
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
    <div class="calendar-grid" id="calendar-grid">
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
          aria-label={formatDate(cell.date, { dateStyle: 'full' })}
          data-day={cell.date}
        >
          <button
            class={['date-number', { 'is-today': cell.date === p.today }]}
            aria-pressed={p.selected === cell.date}
            aria-label={formatDate(cell.date, { dateStyle: 'full' })}
            onclick={(e) => select(cell.date, e.currentTarget)}
          >
            {day(cell.date).getDate()}
          </button>
          {#each cell.rows.slice(0, 3) as r (r.item.id + ':' + (r.slot?.id ?? 'item'))}
            {const priority = $derived(!r.birthday && !['event', 'medication', 'budget', 'loan'].includes(r.item.kind))}
            {const completed = $derived(occurrenceCompleted(r))}
            <button
              class={[
                'calendar-entry chip',
                r.birthday ? 'anniversary' : r.item.kind,
                priority && 'priority-' + r.item.priority,
                {
                  done: completed,
                  movable: !r.derived && !r.continuation && !r.slot,
                  lifted: drag?.id === r.item.id,
                  imminent:
                    priority &&
                    !completed &&
                    r.item.priority === 'high' &&
                    cell.date <= shift(p.today, 7)
                }
              ]}
              onpointerdown={(e) => {
                if (!r.derived && !r.continuation && !r.slot) grab(e, r.item.id, r.title);
              }}
              onlostpointercapture={(e) => {
                if (e.pointerId === start?.pointer) cancel();
              }}
              onclick={(e) => {
                if (r.installment) p.loanPayment = r;
                else if (r.derived || r.continuation || r.slot || !e.detail || !suppressClick)
                  p.edit(r.item, { occurrenceDate: r.date, occurrenceId: r.slot?.id });
              }}
              title={r.birthday || r.item.kind === 'event' ? r.title : r.title + ' · ' + r.item.priority}
              aria-label={r.installment
                ? r.title + (r.completed ? ', paid' : ', unpaid')
                : priority
                  ? r.title + (r.number ? ' occurrence ' + r.number + ' of ' + r.total : '') +
                    ', ' +
                    r.item.priority +
                    ' priority' +
                    (!completed && r.item.priority === 'high' && cell.date <= shift(p.today, 7)
                      ? ', due soon or overdue'
                      : '')
                  : r.title}
            >
              {#if priority}<span class="priority-mark">
                  {r.item.priority === 'high' ? '!!' : r.item.priority === 'medium' ? '!' : '·'}
                </span>{/if}<span class="calendar-entry-title">{r.title}</span>{#if r.number} <span class="occurrence-number" aria-hidden="true">{r.number}/{r.total}</span>{/if}{#if r.birthday || r.item.kind === 'anniversary'}<span class="birthday-cake" aria-hidden="true">🎂</span>{/if}
            </button>
          {/each}
          {#if cell.rows.length > 3}<button class="more-items" onclick={(e) => select(cell.date, e.currentTarget)}>
              + {cell.rows.length - 3} more
            </button>{/if}
        </div>
      {/each}
    </div>
    <div class={['calendar-footer', { 'is-clear-open': clearOpen }]}>
      <div class="calendar-legend" role="group" aria-label="Calendar filters">
        {#each palette as [key, label]}
          <button
            type="button"
            class="calendar-filter"
            data-calendar-filter={key}
            aria-pressed={p.filters[key]}
            onclick={() => (p.filters[key] = !p.filters[key])}
          >
            <i class={'legend-dot ' + (key === 'todo' ? 'task' : key) + '-dot'} aria-hidden="true"></i>
            {key === 'todo' ? 'Tasks' : label}
          </button>
        {/each}
        <button
          id="colors-button"
          type="button"
          aria-label="Calendar colours"
          title="Calendar colours"
          onclick={() => {
            colors = { ...p.data.user.colors };
            preview = true;
            p.notice = '';
            colorDialog.showModal();
          }}
        >
          <span class="calendar-color-icon" aria-hidden="true"></span>
        </button>
      </div>
      <div
        id="calendar-clear-controls"
        class={['calendar-clear-controls', { 'is-open': clearOpen }]}
        role="group"
        aria-label="Complete calendar items"
        onpointerenter={(e) => {
          if (e.pointerType === 'mouse') clearOpen = true;
        }}
        onpointerdown={(e) => {
          if (e.pointerType !== 'mouse') {
            clearTimeout(clearTimer);
            clearPointers.add(e.pointerId);
            clearOpen = true;
          }
        }}
        onpointerup={clearTouchEnd}
        onpointercancel={clearTouchEnd}
        onlostpointercapture={clearTouchEnd}
        onpointerleave={(e) => {
          if (e.pointerType === 'mouse' && !e.currentTarget.contains(document.activeElement))
            clearOpen = false;
        }}
        onfocusin={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clearOpen = true;
        }}
        onfocusout={(e) => {
          if (
            !e.currentTarget.contains(e.relatedTarget as Node | null) &&
            !e.currentTarget.matches(':hover')
          )
            clearOpen = false;
        }}
      >
        <Hold
          label="clear day"
          id="clear-day"
          controls="clear-month"
          expanded={clearOpen}
          disabled={p.busy}
          action={() => complete(false)}
          confirmation="Mark open items on the selected day complete? Loan installments must be completed individually."
        />
        <Hold
          label="clear month"
          id="clear-month"
          class="calendar-clear-month"
          duration={2700}
          inert={!clearOpen}
          disabled={p.busy}
          action={() => complete(true)}
          confirmation="Mark open items in this month complete? Loan installments must be completed individually."
        />
      </div>
    </div>
  </section>
  <aside class="right-column">
    <section class={['side-card', 'day-card', { 'today-backdrop': p.selected === p.today }]} bind:this={dayPanel}>
      <div class="side-heading">
        <h3 id="day-title">
          {p.selected === p.today ? 'Today' : formatDate(p.selected, { weekday: 'long' })}
        </h3>
      </div>
      <p id="day-subtitle" class="muted day-subtitle">
        {formatDate(p.selected, { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      {#key p.selected}
        <div id="day-items" {@attach feed}>
          {#each sections as section (section.title)}
            <section class={['day-section', { 'ongoing-section': section.title === 'Ongoing tasks' }]}>
              <h4 class="day-section-title">{section.title}</h4>
              {#each section.entries as r (r.item.id + ':' + (r.slot?.id ?? 'item'))}
                {#if r.installment}<LoanRow entry={r} />{:else}<Entry {...r} />{/if}
              {:else}<p class="day-section-empty">
                  No {section.title.toLowerCase()} for this day.
                </p>{/each}
            </section>
          {/each}
        </div>
      {/key}
      <button
        class="add-day"
        id="add-day"
        aria-label="Add to this day"
        onclick={() => p.create('event', p.selected)}
      >
        ＋ <span>Add to this day</span>
      </button>
    </section>
  </aside>
  {#if dayDrawerOpen}
    <DayDrawer bind:open={dayDrawerOpen} {palette} complete={() => complete(false)} />
  {/if}
</div>
<dialog
  id="colors-dialog"
  aria-labelledby="palette-heading"
  bind:this={colorDialog}
  onclose={() => (preview = false)}
  oncancel={(e) => {
    if (p.busy) e.preventDefault();
  }}
>
  <form
    id="colors-form"
    class="stack"
    onsubmit={async (e) => {
      e.preventDefault();
      if (ready && !p.busy && (await p.act({ op: 'colors', colors: { ...colors } })))
        colorDialog.close();
    }}
  >
    <div class="dialog-head"><h2 id="palette-heading">Calendar colours</h2></div>
    <p class="muted">
      {p.data.demo
        ? 'Preview only: colours reset when the page reloads.'
        : 'Colours are saved to your account.'}
    </p>
    {#each palette as [key, label]}
      <div class="picker">
        <label for={'color-' + key}>{label}</label>
        <input
          type="color"
          name={key}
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
    width: 50px;
    height: 40px;
    padding: 3px;
    cursor: pointer;
  }
  .picker input:not([type='color']) {
    font-family: monospace;
    font-size: 0.95rem;
  }
</style>
