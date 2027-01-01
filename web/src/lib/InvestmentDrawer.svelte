<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import InvestmentChart from './InvestmentChart.svelte';
  import { dayKey } from './domain';
  import { decimal, investmentFormatter, marketKey, type Holding, type MarketData } from './investments';

  type Asset = { symbol: string; exchange: string; currency: string; name?: string };
  type Result = { symbol: string; name: string; exchange: string; currency: string; type: string };
  type Sale = { id: string; updatedAt: string; quantity: string; unitPrice: string; saleDate: string; eurProceeds: string; requestId: string };

  let {
    open = $bindable(false), currency, usdEur, asset, holding, watched, market, loading, notice,
    search, select, save, sell, watch, unwatch, remove
  }: {
    open: boolean;
    currency: 'USD' | 'EUR';
    usdEur: number | null;
    asset?: Asset;
    holding?: Holding;
    watched: boolean;
    market?: MarketData;
    loading: boolean;
    notice: string;
    search: (symbol: string) => Promise<Result[]>;
    select: (asset: Asset) => void;
    save: (holding: { symbol: string; exchange: string; currency: string; shares: number; averagePrice: number; id?: string; updatedAt?: string }) => Promise<boolean>;
    sell: (sale: Sale) => Promise<boolean>;
    watch: (asset: Asset) => Promise<boolean>;
    unwatch: () => Promise<boolean>;
    remove: (holding: Holding) => Promise<boolean>;
  } = $props();

  let dialog: HTMLDialogElement;
  let closing = $state(false);
  let busy = $state(false);
  let query = $state('');
  let results = $state<Result[]>([]);
  let searched = $state(false);
  let searching = $state(false);
  let searchError = $state('');
  let error = $state('');
  let status = $state('');
  let shares = $state('');
  let averagePrice = $state('');
  let averageDirty = $state(false);
  let saleShares = $state('');
  let salePrice = $state('');
  let saleEur = $state('');
  let saleDate = $state('');
  let selling = $state(false);
  let confirmingRemove = $state(false);
  let searchGeneration = 0;
  const saleRequests = new Map<string, string>();
  const selectedMarket = $derived(asset && market && marketKey(asset) === marketKey(market) ? market : undefined);
  const factor = $derived.by(() => {
    if (!asset) return null;
    const native = asset.currency.toUpperCase();
    if (native === currency) return 1;
    const usdRate = usdEur !== null && Number.isFinite(usdEur) && usdEur > 0 ? usdEur : null;
    const eurRate = native === 'EUR' ? 1 : native === 'USD' && usdRate !== null ? usdRate :
      selectedMarket?.rateAsOf && Number.isFinite(selectedMarket.eurRate) && selectedMarket.eurRate > 0
        ? selectedMarket.eurRate : null;
    if (eurRate === null) return null;
    return currency === 'EUR' ? eurRate : usdRate === null ? null : eurRate / usdRate;
  });
  const points = $derived(selectedMarket && factor !== null
    ? selectedMarket.history.filter((point) => Number.isFinite(point.close))
      .map((point) => ({ date: point.date, value: point.close * factor })) : []);

  $effect(() => {
    if (open && !dialog.open) { closing = false; dialog.showModal(); }
    else if (!open && dialog.open) { closing = false; dialog.close(); }
  });

  $effect(() => {
    // Reset forms when the selected instrument or holding version changes.
    const key = asset ? marketKey(asset) : '';
    const current = holding && key === marketKey(holding) ? holding : undefined;
    shares = current ? plainDecimal(current.shares) : '';
    averagePrice = '';
    averageDirty = false;
    saleShares = '';
    salePrice = '';
    saleEur = '';
    saleDate = dayKey();
    selling = false;
    confirmingRemove = false;
    error = '';
    status = '';
  });

  let previousCurrency: 'USD' | 'EUR' | undefined;
  $effect(() => {
    const selectedCurrency = currency;
    const rate = factor;
    const key = asset ? marketKey(asset) : '';
    const current = holding && key === marketKey(holding) ? holding : undefined;
    const changedCurrency = previousCurrency !== undefined && previousCurrency !== selectedCurrency;
    previousCurrency = selectedCurrency;
    if (changedCurrency && untrack(() => averageDirty)) {
      averagePrice = '';
      averageDirty = true;
      error = 'Display currency changed. Re-enter the average purchase price.';
    } else if (!untrack(() => averageDirty)) {
      averagePrice = current && rate !== null ? plainDecimal(current.averagePrice * rate) : '';
    }
  });

  function plainDecimal(value: number) {
    const text = String(value);
    if (!/[eE]/.test(text)) return text;
    const [digits, exponentText] = text.split(/[eE]/);
    const exponent = Number(exponentText);
    const parts = digits.split('.');
    const combined = parts.join('');
    const point = parts[0].length + exponent;
    if (point <= 0) return `0.${'0'.repeat(-point)}${combined}`;
    if (point >= combined.length) return combined + '0'.repeat(point - combined.length);
    return `${combined.slice(0, point)}.${combined.slice(point)}`;
  }

  function closeDrawer() {
    if (busy || closing) return;
    searchGeneration++;
    searching = false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) dialog.close();
    else closing = true;
  }
  function finishClosing(event: AnimationEvent) {
    if (event.target === dialog && event.animationName === 'investment-drawer-exit' && closing) dialog.close();
  }
  function cancelClosing(event: AnimationEvent) {
    if (event.target === dialog && closing) dialog.close();
  }
  onMount(() => {
    dialog.addEventListener('animationcancel', cancelClosing);
    return () => dialog.removeEventListener('animationcancel', cancelClosing);
  });
  function money(value: number, unit: string) {
    return investmentFormatter(unit).format(value);
  }
  async function findStocks() {
    if (busy || searching) return;
    const symbol = query.trim().toUpperCase();
    searchError = '';
    results = [];
    searched = false;
    if (!/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(symbol)) {
      searchError = 'Enter a stock ticker (up to 20 letters, numbers, dots or hyphens).';
      return;
    }
    const generation = ++searchGeneration;
    searching = true;
    try {
      const found = await search(symbol);
      if (generation !== searchGeneration) return;
      results = found.slice(0, 10);
      searched = true;
    } catch (failure) {
      if (generation === searchGeneration)
        searchError = failure instanceof Error ? failure.message : 'Stock search failed. Please try again.';
    } finally {
      if (generation === searchGeneration) searching = false;
    }
  }
  function choose(result: Result) {
    searchGeneration++;
    searching = false;
    results = [];
    searched = false;
    searchError = '';
    query = result.symbol;
    select({ symbol: result.symbol, name: result.name, exchange: result.exchange, currency: result.currency });
  }
  async function run(action: () => Promise<boolean>, success: string) {
    if (busy) return false;
    busy = true;
    error = '';
    status = '';
    try {
      const ok = await action();
      if (ok) status = success;
      else error = 'The action was not completed. Check the message above before retrying.';
      return ok;
    } catch {
      error = 'The action could not be completed. Reload and check your portfolio before retrying.';
      return false;
    } finally {
      busy = false;
    }
  }
  async function saveHolding() {
    if (!asset || busy) return;
    if (factor === null) {
      error = 'Current exchange rate unavailable. The average purchase price cannot be saved.';
      return;
    }
    const quantityText = saleDecimal(shares, 6, 1e9);
    const quantity = quantityText === null ? null : Number(quantityText);
    const average = decimal(averagePrice);
    const current = holding && marketKey(holding) === marketKey(asset) ? holding : undefined;
    const nativeAverage = current && !averageDirty ? current.averagePrice : average === null ? null : average / factor;
    if (quantity === null) {
      error = 'Enter positive shares, up to 1 billion with at most 6 decimal places. Legacy holdings outside these limits must be corrected before saving.';
      return;
    }
    if (average === null || average < 0 || nativeAverage === null ||
        !Number.isFinite(nativeAverage) || nativeAverage < 0 || nativeAverage > 1e12) {
      error = 'Enter a valid non-negative average purchase price.';
      return;
    }
    await run(() => save({ symbol: asset.symbol, exchange: asset.exchange, currency: asset.currency,
      shares: quantity, averagePrice: nativeAverage, ...(current ? { id: current.id, updatedAt: current.updatedAt } : {}) }),
    current ? 'Holding updated.' : 'Holding added.');
  }
  function saleDecimal(value: string, places: number, max: number) {
    const text = value.trim().replace(',', '.');
    if (!new RegExp(`^(?:0|[1-9]\\d{0,9})(?:\\.\\d{1,${places}})?$`).test(text)) return null;
    const amount = Number(text);
    return amount > 0 && amount <= max ? text : null;
  }
  async function submitSale() {
    if (!holding || !asset || marketKey(holding) !== marketKey(asset) || busy) return;
    const quantity = saleDecimal(saleShares, 6, 1e9);
    const price = saleDecimal(salePrice, 6, 1e9);
    const proceeds = saleDecimal(saleEur, 2, 1e9);
    const date = saleDate;
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : new Date(NaN);
    if (!quantity || !price || !proceeds || Number(quantity) > holding.shares ||
        !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date ||
        date.startsWith('0000') || date > dayKey()) {
      error = 'Enter a valid sale date, positive amounts and no more than your available shares. Use up to 6 decimal places for shares and unit price. Euro proceeds must be at most 1 billion with up to 2 decimal places.';
      return;
    }
    const signature = JSON.stringify([holding.id, holding.updatedAt, quantity, price, proceeds, date]);
    let requestId = saleRequests.get(signature);
    if (!requestId) { requestId = crypto.randomUUID(); saleRequests.set(signature, requestId); }
    const sale: Sale = { id: holding.id, updatedAt: holding.updatedAt, quantity,
      unitPrice: price, saleDate: date, eurProceeds: proceeds, requestId };
    if (await run(() => sell(sale), 'Sale recorded.')) selling = false;
  }
</script>

<dialog class={['investment-drawer', { 'is-closing': closing }]} bind:this={dialog}
  aria-labelledby="investment-drawer-title"
  onclose={() => { closing = false; open = false; }}
  oncancel={(event) => { event.preventDefault(); closeDrawer(); }}
  onclick={(event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeDrawer();
  }}
  onanimationend={finishClosing}>
  <header class="investment-drawer-header">
    <h2 id="investment-drawer-title">Stock details</h2>
    <button type="button" class="investment-drawer-close" aria-label="Close stock details" disabled={busy} onclick={closeDrawer}>×</button>
  </header>
  <div class="investment-drawer-body">
    {#if notice}<p class="investment-drawer-notice" role="status">{notice}</p>{/if}
    {#if error}<p class="investment-drawer-error" role="alert">{error}</p>{/if}
    {#if status}<p class="investment-drawer-notice" role="status">{status}</p>{/if}
    <form class="investment-drawer-search" onsubmit={(event) => { event.preventDefault(); void findStocks(); }}>
      <label for="investment-ticker">Search stock ticker</label>
      <div class="investment-drawer-search-row">
        <input id="investment-ticker" type="search" bind:value={query} maxlength="20" placeholder="e.g. AAPL" autocomplete="off" disabled={busy || searching} oninput={() => { searchError = ''; results = []; searched = false; }} />
        <button type="submit" disabled={busy || searching}>{searching ? 'Searching…' : 'Search'}</button>
      </div>
    </form>
    {#if searchError}<p class="investment-drawer-error" role="alert">{searchError}</p>{/if}
    {#if searched && !results.length}<p class="investment-drawer-muted" role="status">No stocks found.</p>{/if}
    {#if results.length}
      <ul class="investment-drawer-results" aria-label="Stock search results">
        {#each results as result}
          <li><button type="button" disabled={busy} onclick={() => choose(result)}><strong>{result.symbol}</strong> <span>{result.name}</span><small>{result.exchange || 'Default exchange'} · {result.currency}</small></button></li>
        {/each}
      </ul>
    {/if}
    {#if asset}
      <section class="investment-drawer-section" aria-label="Selected stock">
        <div class="investment-asset-heading">
          <h3>{asset.name || asset.symbol}</h3>
          <p class="investment-drawer-muted">{asset.name && asset.name !== asset.symbol ? `${asset.symbol} · ` : ''}{asset.exchange || 'Default exchange'} · {asset.currency}</p>
        </div>
        {#if loading}<p role="status" class="investment-drawer-muted">Loading market data…</p>
        {:else if selectedMarket && factor !== null}
          {#if selectedMarket.stale}<p class="investment-drawer-muted" role="status">Cached price</p>{/if}
        {:else if selectedMarket}
          <p class="investment-drawer-muted">Price in {currency} unavailable: current exchange rate unavailable. Native price: {money(selectedMarket.price, selectedMarket.currency)} {selectedMarket.currency}.</p>
        {:else}<p class="investment-drawer-muted">Market data unavailable.</p>{/if}
        <InvestmentChart title={`${asset.symbol} stock price`} {currency} {points} kind="stock"
          empty={selectedMarket && factor === null ? `Cannot display history in ${currency}: current exchange rate unavailable.` : 'No stock price history available.'} />
        {#if selectedMarket && factor !== null && selectedMarket.currency !== currency}
          <p class="investment-drawer-muted">Historical prices converted from {selectedMarket.currency} to {currency} at the current exchange rate, not historical rates.</p>
        {/if}
        <p class="investment-drawer-muted">Dividend yield: {selectedMarket?.dividendPercent != null ? `${selectedMarket.dividendPercent.toFixed(2)}%` : '—'}</p>
        <button type="button" disabled={busy} onclick={() => void run(() => watched ? unwatch() : watch(asset), watched ? 'Removed from watchlist.' : 'Added to watchlist.')}>{watched ? 'Remove from watchlist' : 'Add to watchlist'}</button>
      </section>
      <section class="investment-drawer-section">
        <h3>{holding && marketKey(holding) === marketKey(asset) ? 'Edit holding' : 'Add stock'}</h3>
        <form class="investment-drawer-form investment-holding-form" oninput={() => { error = ''; }} onsubmit={(event) => { event.preventDefault(); void saveHolding(); }}>
          <label>Shares <input type="text" inputmode="decimal" bind:value={shares} disabled={busy} placeholder="0.00" /></label>
          <label>Average purchase price ({currency} per share) <input type="text" inputmode="decimal" bind:value={averagePrice} disabled={busy || factor === null} placeholder="0.00" oninput={() => { averageDirty = true; }} /></label>
          {#if factor === null}
            <p class="investment-drawer-muted">Current {asset.currency} to {currency} exchange rate unavailable. Average purchase price cannot be edited or saved.</p>
          {:else if asset.currency !== currency}
            <p class="investment-drawer-muted">The {currency} amount is converted to {asset.currency} for storage using the current exchange rate. Existing purchase prices are displayed at the current rate, not the historical rate.</p>
          {/if}
          <button type="submit" class="investment-holding-submit" disabled={busy || factor === null}>{busy ? 'Saving…' : holding && marketKey(holding) === marketKey(asset) ? 'Save changes' : 'Add stock'}</button>
        </form>
      </section>
      {#if holding && marketKey(holding) === marketKey(asset)}
        <section class="investment-drawer-section">
          <h3>Sell shares</h3>
          <p class="investment-drawer-muted">Record the actual sale and euro proceeds; proceeds are not calculated from the market price.</p>
          {#if !selling}
            <button type="button" class="investment-drawer-danger" disabled={busy} onclick={() => { selling = true; error = ''; }}>Record a sale</button>
          {:else}
            <form class="investment-drawer-form" oninput={() => { error = ''; }} onsubmit={(event) => { event.preventDefault(); void submitSale(); }}>
              <label>Shares sold <input type="text" inputmode="decimal" bind:value={saleShares} disabled={busy} /></label>
              <label>Actual sale price (native {holding.currency} per share) <input type="text" inputmode="decimal" bind:value={salePrice} disabled={busy} /></label>
              <label>Actual euro proceeds (EUR) <input type="text" inputmode="decimal" bind:value={saleEur} disabled={busy} /></label>
              <label>Sale date <input type="date" bind:value={saleDate} max={dayKey()} disabled={busy} /></label>
              <div class="investment-drawer-actions"><button type="submit" class="investment-drawer-danger" disabled={busy}>Confirm sale</button><button type="button" disabled={busy} onclick={() => { selling = false; error = ''; }}>Cancel</button></div>
            </form>
          {/if}
        </section>
        <section class="investment-drawer-section">
          <h3>Remove holding</h3>
          <p class="investment-drawer-muted">Removing a holding does not record a sale or proceeds.</p>
          {#if confirmingRemove}
            <p>Remove {holding.symbol} from your holdings?</p>
            <div class="investment-drawer-actions">
              <button type="button" class="investment-drawer-danger" disabled={busy} onclick={async () => { if (await run(() => remove(holding), 'Holding removed.')) confirmingRemove = false; }}>Yes, remove holding</button>
              <button type="button" disabled={busy} onclick={() => confirmingRemove = false}>Cancel</button>
            </div>
          {:else}<button type="button" class="investment-drawer-danger" disabled={busy} onclick={() => confirmingRemove = true}>Remove holding</button>{/if}
        </section>
      {/if}
    {:else}<p class="investment-drawer-muted">Search for a stock ticker to get started.</p>{/if}
  </div>
</dialog>
