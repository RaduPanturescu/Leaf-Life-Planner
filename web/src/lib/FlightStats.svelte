<script lang="ts">
  import { flightStats, type FlightStatEntry } from './flight-stats';
  import { airlineColorKey } from './flight-colors';
  import Odometer from './Odometer.svelte';

  type AirlineColor = { key: string; color: string };
  type ColorDraft = AirlineColor & { label: string; original: string; defaultColor: string };
  let { flights, colors, colorsLoaded, colorsBusy, colorsError, reloadColors, saveColors }: {
    flights: FlightStatEntry[];
    colors: AirlineColor[];
    colorsLoaded: boolean;
    colorsBusy: boolean;
    colorsError: string;
    reloadColors: () => Promise<void>;
    saveColors: (colors: AirlineColor[]) => Promise<void>;
  } = $props();
  const stats = $derived(flightStats(flights));
  const knownAirlines = $derived(new Set(flights.map((flight) => airlineColorKey(flight.airline)).filter(Boolean)).size);
  const palette = ['#16856f', '#69bba4', '#316fa1', '#d5944c', '#9d78b0', '#de7d74', '#9aa856', '#7898bd'];
  let colorDialog = $state<HTMLDialogElement>();
  let draft = $state<ColorDraft[]>([]);
  let preview = $state(false);
  let saving = $state(false);
  let error = $state('');
  let hovered = $state<string | null>(null);
  let focused = $state<string | null>(null);
  const active = $derived(hovered ?? focused);
  const valid = (color: string) => /^#[0-9a-f]{6}$/i.test(color);
  const ready = $derived(draft.every((item) => valid(item.color)));
  const segments = $derived.by(() => {
    let start = 0;
    return stats.airlines.map((airline, index) => {
      const share = airline.count / stats.total * 100;
      const key = airlineColorKey(airline.label);
      const defaultColor = palette[index % palette.length];
      const saved = colors.find((item) => item.key === key)?.color ?? defaultColor;
      const selected = preview ? draft.find((item) => item.key === key)?.color : undefined;
      const segment = { ...airline, key, share, start, defaultColor, saved, color: selected && valid(selected) ? selected : saved };
      start += share;
      return segment;
    });
  });
  const selected = $derived(segments.find((segment) => segment.key === active));
  const maxYear = $derived(Math.max(0, ...stats.years.map((year) => year.count)));
  function openColors() {
    draft = segments.map((segment) => ({
      key: segment.key, label: segment.label, color: segment.saved,
      original: segment.saved, defaultColor: segment.defaultColor
    }));
    error = '';
    preview = true;
    colorDialog!.showModal();
  }
  async function submitColors() {
    if (!ready || saving) return;
    saving = true;
    error = '';
    try {
      const changed = draft.filter((item) => item.color.toLowerCase() !== item.original.toLowerCase())
        .map(({ label, color }) => ({ key: label, color: color.toLowerCase() }));
      if (changed.length) await saveColors(changed);
      colorDialog!.close();
    } catch (reason) {
      error = reason instanceof Error ? reason.message : 'Could not save airline colours.';
    } finally {
      saving = false;
    }
  }
</script>

{#if stats.total}
  <div class="flight-summary" aria-label="Flight statistics">
    <div><span>Flights</span><strong><Odometer value={stats.total} /></strong></div>
    <div><span>Airports</span><strong><Odometer value={stats.airports.length} /></strong></div>
    <div><span>Airlines</span><strong><Odometer value={knownAirlines} /></strong></div>
    <div><span>Most flown route</span><strong>{stats.routes[0].label}</strong><small>{stats.routes[0].count} {stats.routes[0].count === 1 ? 'flight' : 'flights'}</small></div>
  </div>
  <div class="flight-charts">
    <section class="flight-chart" aria-labelledby="flight-airlines-heading">
      <div class="flight-chart-heading">
        <h3 id="flight-airlines-heading">Flights by airline</h3>
        <button type="button" class="budget-button flight-colors-button" aria-label="Airline colours"
          title="Airline colours" disabled={!colorsLoaded || colorsBusy} onclick={openColors}>
          <span class="calendar-color-icon" aria-hidden="true"></span>
        </button>
      </div>
      {#if colorsError}
        <p class="flight-colors-error" role="alert">{colorsError}
          {#if !colorsLoaded}<button type="button" class="budget-button" disabled={colorsBusy} onclick={() => void reloadColors()}>Retry colours</button>{/if}
        </p>
      {/if}
      <div class="flight-airline-layout">
        <div class="flight-donut">
          <svg viewBox="0 0 200 200" role="group" aria-label="Airline share of recorded flights">
            <g transform="rotate(-90 100 100)">
              {#each segments as segment}
                <!-- svelte-ignore a11y_no_noninteractive_tabindex (Each segment exposes its details on focus.) -->
                <circle class={['flight-segment', { 'flight-segment-active': active === segment.key }]}
                  cx="100" cy="100" r="70" pathLength="100" fill="none" stroke={segment.color}
                  stroke-width="26" stroke-dasharray={`${segment.share} ${100 - segment.share}`}
                  stroke-dashoffset={-segment.start} style:color={segment.color}
                  role="img" aria-label={`${segment.label}: ${segment.count} flights, ${segment.share.toFixed(1)}%`}
                  tabindex="0" onpointerenter={() => hovered = segment.key} onpointerleave={() => hovered = null}
                  onfocus={() => focused = segment.key} onblur={() => focused = null}></circle>
              {/each}
            </g>
          </svg>
          <div class="flight-donut-center" aria-hidden="true">
            <strong>{selected ? `${selected.share.toFixed(1)}%` : stats.total}</strong>
            <span>{selected ? selected.label : 'flights'}</span>
          </div>
        </div>
        <ul class="flight-legend">
          {#each segments as segment}
            <li class={{ 'flight-legend-active': active === segment.key }} role="presentation"
              onpointerenter={() => hovered = segment.key} onpointerleave={() => hovered = null}>
              <span class="flight-swatch" style:background={segment.color}></span><span>{segment.label}</span><strong>{segment.count} · {segment.share.toFixed(1)}%</strong>
            </li>
          {/each}
        </ul>
      </div>
    </section>
    <section class="flight-chart" aria-labelledby="flight-years-heading">
      <h3 id="flight-years-heading">Flights by year</h3>
      <ul class="flight-years">
        {#each stats.years as year}
          <li><span>{year.label}</span><span class="flight-year-track" aria-hidden="true"><span style:width={`${year.count / maxYear * 100}%`}></span></span><strong>{year.count}</strong></li>
        {/each}
      </ul>
    </section>
  </div>
  <dialog class="flight-colors-dialog" bind:this={colorDialog} aria-labelledby="flight-colors-heading"
    onclose={() => preview = false} oncancel={(event) => { if (saving) event.preventDefault(); }}>
    <form class="stack" onsubmit={(event) => { event.preventDefault(); void submitColors(); }}>
      <div class="dialog-head"><h2 id="flight-colors-heading">Airline colours</h2></div>
      <p class="muted">Colours are saved to your account.</p>
      {#each draft as item, index (item.key)}
        <div class="flight-picker">
          <label for={'flight-color-' + index}>{item.label}</label>
          <input type="color" id={'flight-color-' + index} value={valid(item.color) ? item.color : item.original}
            disabled={saving} oninput={(event) => item.color = event.currentTarget.value}
            onchange={(event) => item.color = event.currentTarget.value} />
          <input aria-label={item.label + ' hex'} bind:value={item.color} maxlength="7" disabled={saving}
            aria-invalid={!valid(item.color)} spellcheck={false} />
        </div>
      {/each}
      {#if !ready}<small role="alert">Use a six-digit colour such as #3072b5.</small>{/if}
      {#if error}<small role="alert">{error}</small>{/if}
      <div class="row wrap">
        <button class="soft" type="button" disabled={saving} onclick={() => { for (const item of draft) item.color = item.defaultColor; }}>Reset colours</button>
        <button class="secondary push" type="button" disabled={saving} onclick={() => colorDialog!.close()}>Cancel</button>
        <button class="primary" disabled={!ready || saving}>Save colours</button>
      </div>
    </form>
  </dialog>
{/if}

<style>
  .flight-summary { display: flex; flex-wrap: wrap; gap: 20px 48px; }
  .flight-summary > div { display: grid; align-content: start; gap: 5px; }
  .flight-summary > div > span, .flight-summary > div > small { color: var(--budget-muted); font-size: .82rem; }
  .flight-summary strong { font-size: clamp(1.25rem, 2.2vw, 1.8rem); overflow-wrap: anywhere; }
  .flight-charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px; }
  .flight-chart { min-width: 0; }
  .flight-chart h3 { margin: 0 0 14px; font-size: 1rem; }
  .flight-chart-heading { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
  .flight-chart-heading h3 { margin: 0; }
  .flight-colors-button { padding: 6px; }
  .flight-colors-error { color: #b51e3d; font-size: .82rem; }
  .flight-airline-layout { display: flex; align-items: center; flex-wrap: wrap; gap: 20px; }
  .flight-donut { position: relative; flex: 0 0 180px; width: 180px; height: 180px; }
  .flight-donut svg { width: 100%; height: 100%; overflow: visible; }
  .flight-segment { cursor: pointer; transform-box: view-box; transform-origin: 50% 50%; transition: transform .4s cubic-bezier(.2,.8,.2,1), filter .4s cubic-bezier(.2,.8,.2,1), stroke .4s cubic-bezier(.2,.8,.2,1); }
  .flight-segment-active { transform: scale(1.04); filter: brightness(1.18) drop-shadow(0 0 8px currentColor); }
  .flight-segment:focus-visible { outline: none; stroke-width: 30; }
  .flight-donut-center { position: absolute; inset: 0; display: grid; align-content: center; justify-items: center; pointer-events: none; }
  .flight-donut-center strong { font-size: 1.5rem; }
  .flight-donut-center span { max-width: 115px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--budget-muted); font-size: .8rem; }
  .flight-legend, .flight-years { list-style: none; padding: 0; margin: 0; }
  .flight-legend { flex: 1; min-width: 180px; }
  .flight-legend li { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 5px 0; font-size: .82rem; }
  .flight-legend li > span:nth-child(2) { overflow-wrap: anywhere; }
  .flight-legend-active { color: var(--budget-accent); font-weight: 700; }
  .flight-swatch { width: 10px; height: 10px; border-radius: 50%; }
  .flight-years { display: grid; gap: 12px; }
  .flight-years li { display: grid; grid-template-columns: 42px minmax(0, 1fr) 30px; align-items: center; gap: 8px; font-size: .82rem; }
  .flight-year-track { height: 9px; border-radius: 6px; background: var(--budget-soft); overflow: hidden; }
  .flight-year-track span { display: block; height: 100%; border-radius: inherit; background: #16856f; }
  .flight-years strong { text-align: right; }
  .flight-colors-dialog { width: min(480px, calc(100% - 30px)); }
  .flight-picker { display: grid; grid-template-columns: minmax(0, 1fr) 56px 102px; gap: 10px; align-items: center; }
  .flight-picker label { overflow-wrap: anywhere; }
  .flight-picker input { margin-top: 0; }
  .flight-picker input[type='color'] { width: 50px; height: 40px; padding: 3px; cursor: pointer; }
  .flight-picker input:not([type='color']) { font-family: monospace; font-size: .95rem; }
  @media (max-width: 700px) { .flight-charts { grid-template-columns: minmax(0, 1fr); } }
  @media (prefers-reduced-motion: reduce) { .flight-segment { transition: none; } }
</style>
