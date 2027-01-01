<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import Entry from './Entry.svelte';
  import Hold from './Hold.svelte';
  import LoanRow from './LoanRow.svelte';
  import { dayKey, occurrenceGroup, formatDate, monthAt, ongoingSlots, shift, taskSegment, type Occurrence } from './domain';
  import { formatMinutes } from './time';
  import { serializeTaskSlots, taskSlotSegment } from './ongoing';
  import type { Colors, Item } from './model';
  import { planner } from './planner.svelte';

  let {
    open = $bindable(false),
    palette,
    complete
  }: {
    open: boolean;
    palette: readonly (readonly [keyof Colors, string])[];
    complete: () => void;
  } = $props();
  const p = planner();
  let dialog: HTMLDialogElement;
  let body: HTMLDivElement;
  let timeline: HTMLElement;
  let closing = $state(false);
  let announcement = $state('');
  let now = $state(new Date());
  const hourHeight = 50;
  const nowMinute = $derived(now.getHours() * 60 + now.getMinutes());
  const nowPosition = $derived(nowMinute / 60 * hourHeight);
  const todaySelected = $derived(p.selected === dayKey(now));
  // Match the 14px hour labels and 20px current-time badge in the timeline.
  function hourOverlapsCurrent(hour: number) {
    return todaySelected && Math.abs(hour * hourHeight + 9 - nowPosition) < 17;
  }
  type Block = {
    entry: Occurrence;
    start: number;
    end: number;
    hasDuration: boolean;
    continuesBefore: boolean;
    continuesAfter: boolean;
    lane: number;
    lanes: number;
  };
  const entries = $derived(p.entries(p.selected).filter((entry) => p.filters[occurrenceGroup(entry)]));
  const ongoing = $derived(p.filters.todo
    ? p.data.items.filter((item) => item.kind === 'todo' && !item.date && !item.completed)
    : []);
  const schedule = $derived.by(() => {
    const untimed: Occurrence[] = [];
    const blocks: Block[] = [];
    for (const entry of entries) {
      const time = entry.slot?.time ?? entry.item.details.time;
      if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        untimed.push(entry);
        continue;
      }
      const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
      const segment = entry.slot ? taskSlotSegment(entry.slot, p.selected) : taskSegment(entry.item, p.selected);
      blocks.push({
        entry,
        start: segment?.start ?? start,
        end: segment?.end ?? Math.min(1440, start + 15),
        hasDuration: !!segment,
        continuesBefore: segment?.continuesBefore ?? false,
        continuesAfter: segment?.continuesAfter ?? false,
        lane: 0,
        lanes: 1
      });
    }
    blocks.sort((a, b) => a.start - b.start || b.end - a.end);
    let group: Block[] = [];
    let laneEnds: number[] = [];
    let groupEnd = 0;
    let maxLanes = 1;
    function finishGroup() {
      for (const block of group) block.lanes = laneEnds.length;
      maxLanes = Math.max(maxLanes, laneEnds.length);
      group = [];
      laneEnds = [];
    }
    for (const block of blocks) {
      if (group.length && block.start >= groupEnd) finishGroup();
      const free = laneEnds.findIndex((end) => end <= block.start);
      block.lane = free < 0 ? laneEnds.length : free;
      const visualEnd = Math.max(block.end, block.start + 44 * 60 / hourHeight);
      laneEnds[block.lane] = visualEnd;
      groupEnd = group.length ? Math.max(groupEnd, visualEnd) : visualEnd;
      group.push(block);
    }
    finishGroup();
    const hours = Array.from({ length: 24 }, () => [] as Block[]);
    for (const block of blocks) hours[Math.floor(block.start / 60)].push(block);
    return { untimed, hours, maxLanes };
  });

  function movable(entry: Occurrence) {
    return !entry.derived && (entry.item.kind === 'event' || entry.item.kind === 'todo');
  }
  let start: { pointer: number; x: number; y: number; entry: Occurrence; displayedStart: number; date: string } | undefined;
  let drag = $state<{ item: Item; minute?: number }>();
  let scrolling = 0;
  let pointerX = 0;
  let pointerY = 0;
  function destination(x: number, y: number) {
    const rect = timeline.getBoundingClientRect();
    const visible = body.getBoundingClientRect();
    if (x < visible.left || x > visible.right || x < rect.left + 52 || x > rect.right ||
        y < visible.top || y > visible.bottom ||
        y < rect.top || y >= rect.bottom) return undefined;
    return Math.max(0, Math.min(1425, Math.round((y - rect.top) / hourHeight * 4) * 15));
  }
  function scrollAtEdge() {
    cancelAnimationFrame(scrolling);
    if (!drag) return;
    const bounds = body.getBoundingClientRect();
    const delta = pointerY < bounds.top + 55 ? -10 : pointerY > bounds.bottom - 55 ? 10 : 0;
    if (!delta) return;
    scrolling = requestAnimationFrame(() => {
      const before = body.scrollTop;
      body.scrollTop += delta;
      if (before === body.scrollTop || !drag) return;
      drag = { ...drag, minute: destination(pointerX, pointerY) };
      scrollAtEdge();
    });
  }
  function grab(event: PointerEvent & { currentTarget: HTMLButtonElement }, entry: Occurrence, displayedStart: number) {
    if (!event.isPrimary || event.button !== 0 || p.busy || start || resizeStart) return;
    start = { pointer: event.pointerId, x: event.clientX, y: event.clientY, entry, displayedStart, date: p.selected };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function carry(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointer) return;
    if (!drag && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    drag = { item: start.entry.item, minute: destination(pointerX, pointerY) };
    scrollAtEdge();
  }
  function cancelDrag() {
    cancelAnimationFrame(scrolling);
    start = undefined;
    drag = undefined;
  }
  async function reschedule(entry: Occurrence, date: string, displayedStart: number, minute: number, restoreFocus = false) {
    const item = entry.item;
    const segment = entry.slot ? taskSlotSegment(entry.slot, date) : taskSegment(item, date);
    let destinationDate = date;
    let destinationMinute = minute;
    const originalDate = entry.slot?.date ?? item.date;
    const originalTime = entry.slot?.time ?? item.details.time;
    if (segment?.continuesBefore && originalDate && originalTime) {
      const original = Number(originalTime.slice(0, 2)) * 60 + Number(originalTime.slice(3));
      const shifted = original + minute - displayedStart;
      destinationDate = shift(originalDate, Math.floor(shifted / 1440));
      destinationMinute = ((shifted % 1440) + 1440) % 1440;
    }
    const time = formatMinutes(destinationMinute);
    if (item.kind === 'todo' && !item.date) {
      if (entry.slot && entry.slot.date === destinationDate && entry.slot.time === time) return;
      if (await p.scheduleTask(item, destinationDate, time, entry.slot?.id)) {
        announcement = `${item.title} scheduled for ${formatDate(destinationDate)} at ${time}.`;
        if (restoreFocus) {
          await tick();
          const selector = entry.slot ? `[data-day-slot="${entry.slot.id}"]` : `[data-ongoing-move="${item.id}"]`;
          dialog.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
        }
      }
      return;
    }
    const details = { ...item.details, time };
    if (item.kind === 'todo' && !details.duration) details.duration = '60';
    if (item.date === destinationDate && item.details.time === time && details.duration === item.details.duration) return;
    if (await p.update(item, { date: destinationDate, details })) {
      announcement = `${item.title} moved to ${formatDate(destinationDate)} at ${time}.`;
      if (restoreFocus) {
        await tick();
        dialog.querySelector<HTMLButtonElement>(`[data-day-move="${item.id}"]`)?.focus({ preventScroll: true });
      }
    }
  }
  function drop(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointer) return;
    const current = start;
    const minute = drag?.minute;
    cancelDrag();
    if (minute !== undefined && current.date === p.selected)
      void reschedule(current.entry, current.date, current.displayedStart, minute);
  }
  function moveWithKeyboard(event: KeyboardEvent, entry: Occurrence, displayedStart: number) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const step = event.shiftKey ? 60 : 15;
    const minute = Math.max(0, Math.min(1425, Math.floor(displayedStart / 15) * 15 + (event.key === 'ArrowUp' ? -step : step)));
    void reschedule(entry, p.selected, displayedStart, minute, true);
  }
  let resizeStart: { pointer: number; y: number; scrollTop: number; entry: Occurrence; date: string; duration: number; end: number } | undefined;
  let resizing = $state<{ duration: number; end: number }>();
  let resizeScrolling = 0;
  let resizeY = 0;
  let resizeBeyond = 0;
  let resizeBoundaryTime = 0;
  let resizeDirection = 0;

  function taskDuration(entry: Occurrence) {
    const duration = entry.slot?.duration ?? Number(entry.item.details.duration);
    return Number.isInteger(duration) && duration >= 1 && duration <= 1440 ? duration : 15;
  }

  function resizeDuration(duration: number, delta: number) {
    return Math.max(15, Math.min(1440, duration + Math.round(delta / 15) * 15));
  }

  function resizePreview() {
    if (!resizeStart) return;
    const distance = resizeY - resizeStart.y + body.scrollTop - resizeStart.scrollTop + resizeBeyond;
    const bounded = Math.max((15 - resizeStart.duration) / 60 * hourHeight,
      Math.min((1440 - resizeStart.duration) / 60 * hourHeight, distance));
    resizeStart.y += distance - bounded;
    const delta = bounded / hourHeight * 60;
    const duration = resizeDuration(resizeStart.duration, delta);
    resizing = { duration, end: Math.max(0, Math.min(1440, resizeStart.end + duration - resizeStart.duration)) };
  }

  function resizeAtEdge() {
    cancelAnimationFrame(resizeScrolling);
    if (!resizeStart || !resizing) return;
    const bounds = body.getBoundingClientRect();
    const delta = resizeY < bounds.top + 55 ? -10 : resizeY > bounds.bottom - 55 ? 10 : 0;
    if (!delta || delta * resizeDirection < 0) {
      resizeBoundaryTime = 0;
      return;
    }
    resizeScrolling = requestAnimationFrame(() => {
      const before = body.scrollTop;
      body.scrollTop += delta;
      if (!resizeStart) return;
      if (before === body.scrollTop) {
        if (delta < 0) return;
        const now = performance.now();
        if (resizeBoundaryTime) {
          // Continue the drag beyond the last visible hour without changing the selected day.
          const maximum = (1440 - resizeStart.duration) / 60 * hourHeight -
            (resizeY - resizeStart.y + body.scrollTop - resizeStart.scrollTop);
          resizeBeyond = Math.min(Math.max(0, maximum), resizeBeyond + (now - resizeBoundaryTime) * 0.1);
        }
        resizeBoundaryTime = now;
      } else {
        resizeBoundaryTime = 0;
      }
      resizePreview();
      resizeAtEdge();
    });
  }

  function beginResize(event: PointerEvent & { currentTarget: HTMLButtonElement }, block: Block) {
    if (!event.isPrimary || event.button !== 0 || p.busy || start || resizeStart) return;
    const duration = taskDuration(block.entry);
    resizeStart = { pointer: event.pointerId, y: event.clientY, scrollTop: body.scrollTop, entry: block.entry, date: p.selected, duration, end: block.continuesAfter ? block.start + duration : block.end };
    resizeY = event.clientY;
    resizeBeyond = 0;
    resizeBoundaryTime = 0;
    resizeDirection = 0;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function carryResize(event: PointerEvent) {
    if (!resizeStart || event.pointerId !== resizeStart.pointer) return;
    if (!resizing && Math.abs(event.clientY - resizeStart.y) < 6) return;
    if (event.clientY !== resizeY) resizeDirection = Math.sign(event.clientY - resizeY);
    resizeY = event.clientY;
    const bounds = body.getBoundingClientRect();
    if (resizeY <= bounds.bottom - 55) resizeBoundaryTime = 0;
    resizePreview();
    resizeAtEdge();
  }

  function cancelResize() {
    cancelAnimationFrame(resizeScrolling);
    resizeStart = undefined;
    resizing = undefined;
    resizeBeyond = 0;
    resizeBoundaryTime = 0;
    resizeDirection = 0;
  }

  async function saveDuration(entry: Occurrence, duration: number, restoreFocus = false) {
    const item = p.data.items.find((candidate) => candidate.id === entry.item.id);
    if (!item || item.kind !== 'todo' || (entry.slot ? !!item.date : !item.date)) {
      p.notice = 'This task is no longer available.';
      return;
    }
    if (entry.slot) {
      const slots = ongoingSlots(item);
      if (!slots.some((slot) => slot.id === entry.slot!.id)) {
        p.notice = 'This scheduled occurrence no longer exists.';
        return;
      }
      if (slots.find((slot) => slot.id === entry.slot!.id)?.duration === duration) return;
      let task_slots: string;
      try {
        task_slots = serializeTaskSlots(slots.map((slot) => slot.id === entry.slot!.id ? { ...slot, duration } : slot));
      } catch (error) {
        p.notice = (error as Error).message;
        return;
      }
      if (!await p.update(item, { details: { ...item.details, task_slots } })) return;
    } else {
      if (Number(item.details.duration) === duration) return;
      if (!await p.update(item, { details: { ...item.details, duration: String(duration) } })) return;
    }
    announcement = `${entry.title} duration changed to ${formatMinutes(duration)}.`;
    if (restoreFocus) {
      await tick();
      const selector = entry.slot ? `[data-resize-slot="${entry.slot.id}"]` : `[data-day-resize="${item.id}"]`;
      dialog.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
    }
  }

  function finishResize(event: PointerEvent) {
    if (!resizeStart || event.pointerId !== resizeStart.pointer) return;
    const current = resizeStart;
    const duration = resizing?.duration;
    cancelResize();
    if (duration !== undefined && current.date === p.selected) void saveDuration(current.entry, duration);
  }

  function resizeWithKeyboard(event: KeyboardEvent, entry: Occurrence) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const duration = taskDuration(entry);
    const step = event.shiftKey ? 60 : 15;
    void saveDuration(entry, resizeDuration(duration, event.key === 'ArrowUp' ? -step : step), true);
  }
  onDestroy(() => { cancelDrag(); cancelResize(); });

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  onMount(() => {
    dialog.addEventListener('animationcancel', finishClosing);
    let timer: ReturnType<typeof setTimeout>;
    function updateClock() {
      now = new Date();
      clearTimeout(timer);
      timer = setTimeout(updateClock, 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
    }
    updateClock();
    document.addEventListener('visibilitychange', updateClock);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateClock);
      dialog.removeEventListener('animationcancel', finishClosing);
    };
  });

  function moveDay(amount: number) {
    cancelDrag();
    cancelResize();
    p.selected = shift(p.selected, amount);
    p.month = monthAt(p.selected);
  }

  function closeDrawer() {
    if (closing) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) dialog.close();
    else closing = true;
  }

  function finishClosing(event: AnimationEvent) {
    if (event.target === dialog && event.animationName === 'day-drawer-exit' && closing) dialog.close();
  }
</script>

<svelte:window
  onpointermove={(event) => { carry(event); carryResize(event); }}
  onpointerup={(event) => { drop(event); finishResize(event); }}
  onpointercancel={(event) => { if (event.pointerId === start?.pointer) cancelDrag(); if (event.pointerId === resizeStart?.pointer) cancelResize(); }}
  onblur={() => { cancelDrag(); cancelResize(); }}
  onkeydown={(event) => { if (event.key === 'Escape') { cancelDrag(); cancelResize(); } }}
/>

<dialog
  class={['day-drawer', { 'is-closing': closing }]}
  bind:this={dialog}
  aria-label="Day details"
  onclose={() => (open = false)}
  oncancel={(event) => {
    event.preventDefault();
    closeDrawer();
  }}
  onclick={(event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) closeDrawer();
  }}
  onanimationend={finishClosing}
>
  <header class="day-drawer-header">
    <div class="day-drawer-heading">
      <h2>{formatDate(p.selected, { dateStyle: 'full' })}</h2>
      <div class="day-drawer-navigation">
        <button type="button" class="soft" aria-label="Previous day" onclick={() => moveDay(-1)}>‹</button>
        <button type="button" class="soft" aria-label="Next day" onclick={() => moveDay(1)}>›</button>
        <button type="button" class="soft" aria-label="Close day details" onclick={closeDrawer}>×</button>
      </div>
    </div>
    <div class="day-drawer-actions">
      <button type="button" class="secondary" onclick={() => p.create('event', p.selected)}>+ Add to this day</button>
      <Hold
        label="clear day"
        disabled={p.busy}
        action={complete}
        confirmation="Mark open items on the selected day complete? Loan installments must be completed individually."
      />
    </div>
    <div class="day-drawer-filters" role="group" aria-label="Day filters">
      {#each palette as [key, label]}
        <button
          type="button"
          class="calendar-filter"
          aria-pressed={p.filters[key]}
          onclick={() => (p.filters[key] = !p.filters[key])}
        ><i class={'legend-dot ' + (key === 'todo' ? 'task' : key) + '-dot'} aria-hidden="true"></i>{label}</button>
      {/each}
    </div>
  </header>
  <div class="day-drawer-body" bind:this={body}>
    {#if p.notice}
      <div class="notice row" role="alert">
        {p.notice}<button class="push" aria-label="Dismiss" onclick={() => (p.notice = '')}>×</button>
      </div>
    {/if}
    {#if ongoing.length}
      <section class="day-drawer-untimed" aria-labelledby="day-ongoing-title">
        <h3 id="day-ongoing-title">Ongoing tasks</h3>
        {#each ongoing as item (item.id)}
          {const entry = $derived({ item, date: p.selected, title: item.title, derived: false })}
          <div class="day-untimed-entry">
            <button type="button" class="day-drag-handle" disabled={p.busy}
              data-ongoing-move={item.id}
              aria-label={'Schedule ' + item.title + '; drag to a time or use arrow keys'}
              aria-describedby="day-interaction-help"
              onpointerdown={(event) => grab(event, entry, 9 * 60)}
              onlostpointercapture={(event) => { if (event.pointerId === start?.pointer) cancelDrag(); }}
              onkeydown={(event) => moveWithKeyboard(event, entry, 9 * 60)}>⋮⋮</button>
            <Entry {item} inDrawer />
          </div>
        {/each}
      </section>
    {/if}
    {#if schedule.untimed.length}
      <section class="day-drawer-untimed" aria-labelledby="day-untimed-title">
        <h3 id="day-untimed-title">Any time</h3>
        {#each schedule.untimed as entry (entry.item.id)}
          <div class="day-untimed-entry">
            {#if movable(entry)}
              <button type="button" class="day-drag-handle" disabled={p.busy}
                data-day-move={entry.item.id}
                aria-label={'Move ' + entry.title + '; drag to a time or use arrow keys'}
                aria-describedby="day-interaction-help"
                onpointerdown={(event) => grab(event, entry, 9 * 60)}
                onlostpointercapture={(event) => { if (event.pointerId === start?.pointer) cancelDrag(); }}
                onkeydown={(event) => moveWithKeyboard(event, entry, 9 * 60)}>⋮⋮</button>
            {/if}
            {#if entry.installment}<LoanRow {entry} />{:else}<Entry {...entry} inDrawer />{/if}
          </div>
        {/each}
      </section>
    {/if}
    <p class="sr-only" id="day-interaction-help">Use arrow keys in 15-minute steps, or hold Shift for one hour. Hold a resize at the bottom to extend past midnight. Resizing uses a 15-minute minimum; ongoing occurrences can be edited down to one minute.</p>
    <p class="sr-only" role="status">{announcement}</p>
    <section class="day-timeline" aria-label="Hourly schedule" bind:this={timeline}
      style:--day-hour-height={hourHeight + 'px'}
      style:min-width={(52 + schedule.maxLanes * 230) + 'px'}>
      {#if todaySelected}
        <div class="day-current-time" style:top={nowPosition + 'px'}
          aria-label={'Current time ' + formatMinutes(nowMinute)}>
          <span class="day-current-time-label">{formatMinutes(nowMinute)}</span>
          <span class="day-current-time-line" aria-hidden="true"></span>
        </div>
      {/if}
      {#if drag?.minute !== undefined}
        <div class="day-drop-marker" style:top={(drag.minute / 60 * hourHeight) + 'px'} aria-hidden="true">
          {formatMinutes(drag.minute)}
        </div>
      {/if}
      {#if resizing}
        <div class="day-drop-marker" style:top={(resizing.end / 60 * hourHeight) + 'px'} aria-hidden="true">
          Duration {formatMinutes(resizing.duration)}
        </div>
      {/if}
      {#each schedule.hours as hour, index (index)}
        <div class="day-hour" data-hour={String(index).padStart(2, '0')}>
          <div class={['day-hour-label', { 'is-overridden': hourOverlapsCurrent(index) }]}>
            {String(index).padStart(2, '0')}:00
          </div>
          <div class="day-hour-items">
            {#each hour as block (block.entry.item.id + ':' + (block.entry.slot?.id ?? 'item'))}
              <div class={['day-timed-entry', block.entry.item.kind]}
                style:top={((block.start % 60) / 60 * hourHeight) + 'px'}
                style:height={((block.end - block.start) / 60 * hourHeight) + 'px'}
                style:left={(block.lane / block.lanes * 100) + '%'}
                style:width={(100 / block.lanes) + '%'}>
                {#if movable(block.entry)}
                  <button type="button" class="day-drag-handle" disabled={p.busy}
                    data-day-move={block.entry.item.id}
                    data-day-slot={block.entry.slot?.id}
                    aria-label={'Move ' + block.entry.title + (block.entry.number ? ' occurrence ' + block.entry.number + ' of ' + block.entry.total : '') + '; drag to a time or use arrow keys'}
                    aria-describedby="day-interaction-help"
                    onpointerdown={(event) => grab(event, block.entry, block.start)}
                    onlostpointercapture={(event) => { if (event.pointerId === start?.pointer) cancelDrag(); }}
                    onkeydown={(event) => moveWithKeyboard(event, block.entry, block.start)}>⋮⋮</button>
                {/if}
                <time>{formatMinutes(block.start)}{block.hasDuration ? '–' + formatMinutes(block.end) : ''}</time>
                {#if block.entry.installment}<LoanRow entry={block.entry} />{:else}<Entry {...block.entry} inDrawer />{/if}
                {#if block.continuesBefore || block.continuesAfter}
                  <span class="sr-only">{block.continuesBefore ? 'Continued from previous day.' : ''} {block.continuesAfter ? 'Continues tomorrow.' : ''}</span>
                {/if}
                {#if movable(block.entry) && block.entry.item.kind === 'todo' && (block.entry.slot || block.entry.item.date)}
                  <button type="button" class="day-resize-handle" disabled={p.busy}
                    data-day-resize={block.entry.item.id}
                    data-resize-slot={block.entry.slot?.id}
                    aria-label={'Resize ' + block.entry.title + (block.entry.number ? ' occurrence ' + block.entry.number + ' of ' + block.entry.total : '') + '; duration ' + formatMinutes(taskDuration(block.entry)) + '; drag or use arrow keys'}
                    aria-describedby="day-interaction-help"
                    onpointerdown={(event) => beginResize(event, block)}
                    onlostpointercapture={(event) => { if (event.pointerId === resizeStart?.pointer) cancelResize(); }}
                    onkeydown={(event) => resizeWithKeyboard(event, block.entry)}><span aria-hidden="true"></span></button>
                {/if}
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </section>
  </div>
</dialog>
