<script lang="ts">
  import { axisMoney, signedCents, worthSeries, worthPlot, worthDescription } from './budget';
  import { euro, formatDate, monthAt, shift } from './domain';
  import { blank, type Item } from './model';
  import { planner } from './planner.svelte';
  let { month, transactions, baseline }: { month: string; transactions: Item[]; baseline?: Item } =
    $props();
  const p = planner();
  const monthEnd = $derived(shift(monthAt(month, 1), -1));
  const end = $derived(monthEnd < p.today ? monthEnd : p.today);
  const start = $derived(monthAt(baseline?.date ?? month));
  const plot = $derived(worthPlot(worthSeries(transactions, baseline, start, end)));
  const label = $derived(
    plot
      ? 'Net worth history. ' +
          worthDescription(plot.points) +
          '. Use arrow keys to select recorded dates.'
      : ''
  );
  let graphic = $state<SVGSVGElement>();
  let selection = $state.raw<{ index: number; date: string; scope: string }>();
  const scope = $derived([baseline?.id, baseline?.date, end].join('|'));
  const index = $derived(
    selection?.scope === scope && plot?.points[selection.index]?.date === selection.date
      ? selection.index
      : (plot?.points.length ?? 0) - 1
  );
  const selected = $derived(plot?.points[index]);
  const dateLabel = $derived(
    selected
      ? (plot?.sameDayStart && index === 0 ? 'Start of ' : '') +
          formatDate(selected.date, { day: 'numeric', month: 'long', year: 'numeric' })
      : 'Starting value on ' + baseline?.date
  );
  const amount = $derived(euro(selected?.value ?? signedCents(baseline?.details.amount) ?? 0));
  function edit() {
    if (baseline) p.edit(baseline);
    else
      p.editor = {
        draft: {
          ...blank('budget', month),
          title: 'Starting net worth',
          details: { budget_type: 'net_worth' }
        }
      };
  }
  function select(i: number) {
    if (!plot) return;
    const index = Math.max(0, Math.min(plot.points.length - 1, i));
    selection = { index, date: plot.points[index].date, scope };
  }
  /** Points are time-ordered. Binary search avoids scanning the history during every pointer move. */
  function scrub(e: PointerEvent) {
    if (!plot) return;
    if (!graphic) return;
    const rect = graphic.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((e.clientX - rect.left) * 1000) / rect.width;
    const points = plot.points;
    let left = 0,
      right = points.length - 1;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if ((points[mid].x + points[mid + 1].x) / 2 < x) left = mid + 1;
      else right = mid;
    }
    select(left);
  }
  function key(e: KeyboardEvent) {
    const steps: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      Home: 0,
      End: Infinity
    };
    if (!Object.hasOwn(steps, e.key)) return;
    e.preventDefault();
    select(steps[e.key]);
  }
  const dot = (x: number) => `clamp(5px, ${x / 10}%, calc(100% - 5px))`;
</script>

{#if !baseline}
  <div class="budget-worth-setup">
    <button class="budget-button" onclick={edit}>Set starting value</button>
  </div>
  <p class="budget-empty">Set a starting value and date to see your net worth over time.</p>
{:else}
  <div class="budget-worth-summary">
    <button
      class="budget-worth-value"
      onclick={edit}
      title="Edit starting net worth"
      aria-label={'Edit starting net worth; displayed value ' + amount}
    >
      {amount}
    </button>
    <span class="sr-only">{dateLabel}</span>
  </div>
  {#if plot && selected}
    <div class="budget-plot-layout budget-worth-layout">
      <div class="budget-worth-viewport">
        <span id="budget-worth-hint" class="sr-only">
          The line is smoothed between recorded dates. The first point may be the starting balance. Other
          values are end-of-day balances.
        </span>
        <div
          class="budget-worth-chart"
          role="slider"
          aria-valuemin={0}
          aria-valuemax={plot.points.length - 1}
          aria-valuenow={index}
          aria-valuetext={dateLabel + ': ' + amount}
          aria-label={label}
          aria-describedby="budget-worth-hint"
          tabindex="0"
          onpointermove={scrub}
          onpointerdown={(e) => {
            scrub(e);
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onpointerleave={(e) => {
            if (document.activeElement !== e.currentTarget) selection = undefined;
          }}
          onkeydown={key}
        >
          <svg
            bind:this={graphic}
            class="budget-worth-graphic"
            viewBox="0 0 1000 260"
            preserveAspectRatio="none"
            aria-hidden="true"
            style:height="260px"
          >
            <defs>
              <linearGradient id="budget-worth-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#4169e1" stop-opacity=".24" />
                <stop offset="100%" stop-color="#4169e1" stop-opacity="0" />
              </linearGradient>
            </defs>
            <path class="budget-worth-area" d={plot.area} />
            <line class="budget-worth-guide" x1={selected.x} x2="1000" y1={selected.y} y2={selected.y} />
            <path class="budget-worth-line" d={plot.path} />
          </svg>
          <span
            class="budget-worth-dot"
            aria-hidden="true"
            style:left={dot(plot.latest.x)}
            style:top={plot.latest.y + 'px'}
          ></span>
          <span
            class="budget-worth-selected"
            aria-hidden="true"
            style:left={dot(selected.x)}
            style:top={selected.y + 'px'}
            hidden={index === plot.points.length - 1}
          ></span>
          <div class="budget-worth-months">
            {#each plot.labels as text}<span>{text}</span>{/each}
          </div>
        </div>
      </div>
      <div class="budget-worth-axis" aria-hidden="true" style:height="260px">
        {#each plot.ticks as tick}
          <span
            class="budget-axis-tick"
            style:top={tick.y + 'px'}
            hidden={Math.abs(tick.y - selected.y) < 16}
          >
            {axisMoney(tick.value)}
          </span>
        {/each}
        <span class="budget-axis-indicator" style:top={selected.y + 'px'}>
          {axisMoney(selected.value)}
        </span>
      </div>
    </div>
  {:else}
    <p class="budget-empty">
      {start > end
        ? 'No net worth history is available after today.'
        : 'No net worth data in this period. Choose another month or edit your starting date.'}
    </p>
  {/if}
{/if}
