<script lang="ts">
  import { onMount } from 'svelte';
  import { formatDate } from './domain';
  import { planner } from './planner.svelte';
  import type { Flight } from './flights';
  import FlightStats from './FlightStats.svelte';
  import FlightWizard from './FlightWizard.svelte';
  import Hold from './Hold.svelte';

  type Draft = Pick<Flight, 'date' | 'origin' | 'destination' | 'airline' | 'flightNumber' | 'notes'>;
  type AirlineColor = { key: string; color: string };
  const p = planner();
  let flights = $state<Flight[]>([]);
  let loading = $state(true);
  let loaded = $state(false);
  let busy = $state(false);
  let message = $state('');
  let notice = $state('');
  let editing = $state<Flight>();
  let wizard = $state(false);
  let colors = $state<AirlineColor[]>([]);
  let colorsLoaded = $state(false);
  let colorsBusy = $state(false);
  let colorsError = $state('');
  let disposed = false;
  const controller = new AbortController();
  const ordered = $derived([...flights].sort((a, b) => a.date.localeCompare(b.date) || b.updatedAt.localeCompare(a.updatedAt)));

  async function request(init?: RequestInit): Promise<{ flights: Flight[] }> {
    const headers = new Headers(init?.headers);
    headers.set('accept', 'application/json');
    headers.set('x-leaf-account', p.data.user.id);
    let response: Response;
    try {
      response = await fetch('/flights', { ...init, headers, signal: init?.method === 'POST' ? undefined : controller.signal });
    } catch (error) {
      if (init?.method === 'POST' && error instanceof TypeError)
        throw new Error('Connection lost. The change may have completed; reopen the journal before retrying.');
      throw error;
    }
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error('Session expired. Reload to sign in again.');
    const data: unknown = await response.json();
    if (!response.ok) {
      const error = data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
        ? data.message : 'The request could not be completed.';
      throw new Error(error);
    }
    if (!data || typeof data !== 'object' || !('flights' in data) || !Array.isArray(data.flights))
      throw new Error('The flight journal returned an invalid response.');
    return data as { flights: Flight[] };
  }
  async function load() {
    loading = true;
    message = '';
    try {
      const result = await request();
      if (!disposed) { flights = result.flights; loaded = true; }
    } catch (error) {
      if (!disposed) message = error instanceof Error ? error.message : 'Could not load your flights.';
    } finally {
      if (!disposed) loading = false;
    }
  }
  async function colorRequest(changes?: AirlineColor[]) {
    const response = await fetch('/flight-colors', changes ? {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'x-leaf-account': p.data.user.id },
      body: JSON.stringify({ colors: changes })
    } : { headers: { accept: 'application/json', 'x-leaf-account': p.data.user.id }, signal: controller.signal });
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error('Session expired. Reload to sign in again.');
    const data: unknown = await response.json();
    if (!response.ok)
      throw new Error(data && typeof data === 'object' && 'message' in data && typeof data.message === 'string'
        ? data.message : 'Could not load airline colours.');
    const isColor = (value: unknown): value is AirlineColor => !!value && typeof value === 'object' &&
      'key' in value && typeof value.key === 'string' && 'color' in value && typeof value.color === 'string' &&
      /^#[0-9a-f]{6}$/i.test(value.color);
    if (!data || typeof data !== 'object' || !('colors' in data) ||
      !Array.isArray(data.colors) || !data.colors.every(isColor))
      throw new Error('Airline colours returned an invalid response.');
    return data.colors;
  }
  async function reloadColors() {
    if (colorsBusy) return;
    colorsBusy = true;
    colorsError = '';
    try {
      const result = await colorRequest();
      if (!disposed) { colors = result; colorsLoaded = true; }
    } catch (error) {
      if (!disposed) colorsError = error instanceof Error ? error.message : 'Could not load airline colours.';
    } finally {
      if (!disposed) colorsBusy = false;
    }
  }
  async function saveColors(changes: AirlineColor[]) {
    const result = await colorRequest(changes);
    if (!disposed) { colors = result; colorsError = ''; }
  }
  async function write(body: object) {
    const result = await request({
      method: 'POST', headers: { 'content-type': 'application/json', 'x-leaf-account': p.data.user.id },
      body: JSON.stringify(body)
    });
    if (!disposed) flights = result.flights;
  }
  async function save(draft: Draft, original?: Flight) {
    await write({ action: 'save', flight: original ? { ...draft, id: original.id, updatedAt: original.updatedAt } : draft });
    if (!disposed) notice = original ? 'Flight updated.' : 'Flight added.';
  }
  async function remove(flight: Flight) {
    if (busy) return;
    busy = true;
    message = '';
    notice = '';
    try {
      await write({ action: 'delete', id: flight.id, updatedAt: flight.updatedAt });
      if (!disposed) notice = 'Flight deleted.';
    } catch (error) {
      if (!disposed) message = error instanceof Error ? error.message : 'Could not delete the flight.';
    } finally {
      if (!disposed) busy = false;
    }
  }
  onMount(() => {
    if (!p.data.demo) { void load(); void reloadColors(); }
    return () => { disposed = true; controller.abort(); };
  });
</script>

<div class="budget-dashboard flights">
  {#if p.data.demo}
    <p class="budget-muted">Sign in to keep a private flight journal.</p>
  {:else}
    <div class="budget-panel-head flight-heading">
      <h2>Your flights</h2>
      <button class="budget-button budget-primary" disabled={!loaded || busy} onclick={() => { editing = undefined; wizard = true; }}>Add flight</button>
    </div>
    {#if message}<p class="budget-error" role="alert">{message}</p>{/if}
    {#if notice}<p class="budget-muted" role="status">{notice}</p>{/if}
    {#if loading}
      <p class="budget-muted" role="status">Loading your flights…</p>
    {:else if !loaded}
      <button class="budget-button" onclick={() => void load()}>Retry loading flights</button>
    {:else}
      <FlightStats {flights} {colors} {colorsLoaded} {colorsBusy} {colorsError} {reloadColors} {saveColors} />
      <section class="flight-journal" aria-labelledby="flight-journal-heading">
        <div class="budget-panel-head"><h3 id="flight-journal-heading">Flight journal</h3></div>
        {#each ordered as flight (flight.id)}
          <article class="flight-entry">
            <div class="flight-entry-main">
              <strong class="flight-route">{flight.origin} <span aria-label="to">→</span> {flight.destination}</strong>
              <span>{formatDate(flight.date)}</span>
              <span>{flight.airline || 'Unknown airline'}{flight.flightNumber ? ` · ${flight.flightNumber}` : ''}</span>
              {#if flight.notes}<p>{flight.notes}</p>{/if}
            </div>
            <div class="flight-entry-actions">
              <button class="budget-button" disabled={busy} onclick={() => { editing = flight; wizard = true; }}>Edit<span class="sr-only"> {flight.origin} to {flight.destination}, {formatDate(flight.date)}</span></button>
              <Hold label="delete" disabled={busy} action={() => void remove(flight)}
                ariaLabel={`Hold to delete flight ${flight.origin} to ${flight.destination}, ${formatDate(flight.date)}${flight.flightNumber ? `, ${flight.flightNumber}` : ''}, or activate for a confirmation prompt`}
                confirmation={`Delete flight ${flight.origin} to ${flight.destination} on ${formatDate(flight.date)}${flight.flightNumber ? ` (${flight.flightNumber})` : ''}? This cannot be undone.`} />
            </div>
          </article>
        {:else}
          <p class="budget-empty">No flights recorded yet.</p>
        {/each}
      </section>
    {/if}
    {#if wizard}
      <FlightWizard flight={editing} {save} close={() => wizard = false} />
    {/if}
  {/if}
</div>

<style>
  .flight-heading { flex-wrap: wrap; }
  .flight-heading h2 { margin: 0; }
  .flight-journal { position: relative; isolation: isolate; min-width: 0; padding: 8px 0; }
  .flight-journal::before {
    content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
    background: color-mix(in srgb, var(--budget-bg) 24%, transparent);
    backdrop-filter: blur(7px); mask-image: linear-gradient(transparent, #000 16%, #000 84%, transparent);
  }
  .flight-entry { display: flex; justify-content: space-between; align-items: start; gap: 16px; padding: 18px 0; border-bottom: 1px solid var(--budget-border); }
  .flight-entry-main { display: grid; gap: 5px; min-width: 0; overflow-wrap: anywhere; }
  .flight-entry-main > span { color: var(--budget-muted); font-size: .82rem; }
  .flight-entry-main p { margin: 4px 0 0; white-space: pre-wrap; }
  .flight-route { font-size: 1rem; }
  .flight-route span { color: #16856f; }
  .flight-entry-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
  @media (max-width: 600px) { .flight-entry { flex-direction: column; } .flight-entry-actions { justify-content: flex-start; } }
</style>
