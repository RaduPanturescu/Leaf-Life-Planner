<script lang="ts">
  import { onMount } from 'svelte';
  import '../theme/investment-chart.css';
  import { formatDate } from './domain';
  import { investmentFormatter } from './investments';
  import {
    investmentPlot, investmentRange, nearestInvestmentPoint,
    type InvestmentPoint, type InvestmentRange
  } from './investment-chart';

  let {
    title, currency, points, empty, kind = 'portfolio'
  }: {
    title: string;
    currency: 'USD' | 'EUR';
    points: InvestmentPoint[];
    empty: string;
    kind?: 'portfolio' | 'stock';
  } = $props();

  let range = $state<InvestmentRange>('1M');
  const descriptionId = $props.id();
  let selection = $state<{ date: string; range: InvestmentRange }>();
  let graphic = $state<SVGSVGElement>();
  let now = $state(new Date());
  const filtered = $derived(investmentRange(points, range, now));
  const plot = $derived(investmentPlot(filtered));
  const index = $derived.by(() => {
    const found = selection?.range === range
      ? (plot?.points.findIndex((point) => point.date === selection?.date) ?? -1)
      : -1;
    return found >= 0 ? found : (plot?.points.length ?? 0) - 1;
  });
  const selected = $derived(plot?.points[index]);
  const formatter = $derived(investmentFormatter(currency));
  const amount = $derived(selected ? formatter.format(selected.value) : '');
  const dateLabel = $derived(selected ? formatDate(selected.date, {
    day: 'numeric', month: 'long', year: 'numeric'
  }) : '');
  const description = $derived(kind === 'portfolio'
    ? 'Smoothed line; selected values are actual observations. Values are recorded while Investments is open using quotes and exchange rates fetched within three hours. Provider prices may be older, missing days are not reconstructed, and purchases and sales affect the chart.'
    : 'Smoothed line; selected values are actual observations.');

  onMount(() => {
    let timer: ReturnType<typeof setTimeout>;
    function scheduleMidnight() {
      const next = new Date();
      next.setHours(24, 0, 0, 0);
      timer = setTimeout(() => {
        now = new Date();
        scheduleMidnight();
      }, Math.max(1, next.getTime() - Date.now()));
    }
    now = new Date();
    scheduleMidnight();
    return () => clearTimeout(timer);
  });

  function select(index: number) {
    if (!plot) return;
    const point = plot.points[Math.max(0, Math.min(plot.points.length - 1, index))];
    selection = { date: point.date, range };
  }

  function scrub(event: PointerEvent) {
    if (!plot || !graphic) return;
    const rect = graphic.getBoundingClientRect();
    if (rect.width) select(nearestInvestmentPoint(plot.points, (event.clientX - rect.left) * 1000 / rect.width));
  }

  function key(event: KeyboardEvent) {
    const steps: Record<string, number> = {
      ArrowLeft: index - 1, ArrowDown: index - 1,
      ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: Infinity
    };
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    select(steps[event.key]);
  }
</script>

<section class="investment-history-chart" aria-label={title} aria-describedby={descriptionId} title={description}>
  <span id={descriptionId} class="sr-only">{description}</span>
  <div class="investment-history-chart-header">
    <h3>{title}</h3>
    <div class="investment-history-chart-ranges" role="group" aria-label="History range">
      {#each ['1W', '1M', '1Y'] as option}
        <button type="button" aria-pressed={range === option}
          onclick={() => { range = option as InvestmentRange; selection = undefined; }}>{option}</button>
      {/each}
    </div>
  </div>
  {#if plot && selected}
    <div class="investment-history-chart-summary">
      <strong>{amount}</strong>
      <span>{dateLabel}</span>
    </div>
    <div class="investment-history-chart-layout">
      <div class="investment-history-chart-main">
        <div
          class="investment-history-chart-slider"
          role="slider"
          aria-label={title + ' history'}
          aria-valuemin={0}
          aria-valuemax={plot.points.length - 1}
          aria-valuenow={index}
          aria-valuetext={dateLabel + ': ' + amount}
          tabindex="0"
          onpointermove={scrub}
          onpointerdown={(event) => {
            scrub(event);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onkeydown={key}
        >
          <svg bind:this={graphic} viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
            {#each plot.ticks as tick}
              <line class="investment-history-chart-grid" x1="0" x2="1000" y1={tick.y} y2={tick.y} />
            {/each}
            <line class="investment-history-chart-guide" x1={selected.x} x2={selected.x} y1="20" y2="180" />
            {#if plot.points.length > 1}
              <path class="investment-history-chart-line" d={plot.path} />
            {/if}
          </svg>
          <span class="investment-history-chart-dot" aria-hidden="true"
            style:left={selected.x / 10 + '%'} style:top={selected.curveY / 2 + '%'}></span>
        </div>
        <div class="investment-history-chart-dates" aria-hidden="true">
          <span>{formatDate(plot.points[0].date)}</span>
          {#if plot.points.length > 1}<span>{formatDate(plot.points[plot.points.length - 1].date)}</span>{/if}
        </div>
      </div>
      <div class="investment-history-chart-axis" aria-hidden="true">
        {#each plot.ticks as tick}
          <span style:top={tick.y / 2 + '%'}>{formatter.format(tick.value)}</span>
        {/each}
      </div>
    </div>
  {:else}
    <p class="investment-history-chart-empty">
      {points.length
        ? range === '1Y' ? 'No observations in the last year.' : 'No observations in this period. Try a longer range.'
        : empty}
    </p>
  {/if}
</section>
