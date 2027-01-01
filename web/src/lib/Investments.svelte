<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { onMount } from 'svelte';
  import { dayKey, formatDate } from './domain';
  import { planner } from './planner.svelte';
  import { slidePill } from './motion';
  import { awaitInvestmentWrites, investmentWrite } from './investment-write';
  import { displayValue, investmentFormatter, marketKey, retryWait, type Holding, type MarketData, type Stock, type WatchStock } from './investments';
  import InvestmentChart from './InvestmentChart.svelte';
  import InvestmentDrawer from './InvestmentDrawer.svelte';
  import Odometer from './Odometer.svelte';

  type HistoryPoint = { date: string; eur: number; usd: number };
  type SearchResult = { symbol: string; name: string; exchange: string; currency: string; type: string };
  type Sale = { id: string; updatedAt: string; quantity: string; unitPrice: string; saleDate: string; eurProceeds: string; requestId: string };

  const p = planner();
  let holdings = $state<Holding[]>([]);
  let watchlist = $state<WatchStock[]>([]);
  let history = $state<HistoryPoint[]>([]);
  let markets = $state<Record<string, MarketData>>({});
  let marketErrors = $state<Record<string, string>>({});
  let marketLoading = $state<Record<string, boolean>>({});
  let selected = $state<Stock>();
  let drawerOpen = $state(false);
  let currency = $state<'USD' | 'EUR'>('USD');
  let usdEur = $state<number | null>(null);
  let fxMessage = $state('');
  let loading = $state(true);
  let loaded = $state(false);
  let watchLoaded = $state(false);
  let refreshing = $state(false);
  let refreshStatus = $state('');
  let saving = $state(false);
  let needsReload = $state(false);
  let message = $state('');
  let historyMessage = $state('');
  let disposed = false;
  const controller = new AbortController();
  let refreshControl: AbortController | undefined;
  const marketRequests = new Map<string, number>();
  const marketSuccesses = new Map<string, number>();
  let fxRequest: Promise<void> | undefined;
  const total = $derived.by(() => {
    let value = 0;
    let cost = 0;
    for (const item of holdings) {
      const market = markets[marketKey(item)];
      if (!market) return null;
      const convertedValue = converted(item.shares * market.price, item, market);
      const convertedCost = converted(item.shares * item.averagePrice, item, market);
      if (convertedValue === null || convertedCost === null) return null;
      value += convertedValue;
      cost += convertedCost;
    }
    const gain = value - cost;
    return { value, gain, percent: cost ? gain / cost * 100 : null };
  });
  const selectedKey = $derived(selected ? marketKey(selected) : '');
  const selectedHolding = $derived(holdings.find((item) => marketKey(item) === selectedKey));
  const selectedWatch = $derived(watchlist.find((item) => marketKey(item) === selectedKey));
  const convertedTotal = $derived(total?.value ?? null);
  const convertedGain = $derived(total?.gain ?? null);
  const chart = $derived(history.map((point) => ({ date: point.date, value: currency === 'USD' ? point.usd : point.eur })));

  function money(amount: number, unit = currency) {
    return investmentFormatter(unit).format(amount);
  }
  function signed(amount: number) {
    return `${amount > 0 ? '+' : ''}${money(amount)}`;
  }
  function percent(amount: number | null) {
    return amount === null ? '—' : `${amount > 0 ? '+' : ''}${amount.toFixed(2)}%`;
  }
  function readableError(error: unknown) {
    return error instanceof TypeError ? 'Connection lost. Check saved holdings before retrying.' :
      error instanceof Error ? error.message : 'The request could not be completed.';
  }
  class RequestFailure extends Error {
    status: number;
    retryAfter: number | null;
    reason: string | null;
    constructor(message: string, status: number, retryAfter: number | null, reason: string | null) {
      super(message);
      this.status = status;
      this.retryAfter = retryAfter;
      this.reason = reason;
    }
  }
  function staleLabel(reason: string | null) {
    const labels: Record<string, string> = {
      cache_expired: 'refresh needed', minute_quota: 'minute limit reached', daily_quota: 'daily limit reached',
      quota_changed: 'refresh delayed by another request', provider_rate_limit: 'provider rate limit reached',
      refresh_in_progress: 'refresh already in progress', provider_error: 'provider unavailable',
      not_configured: 'API key not configured'
    };
    return labels[reason ?? ''] ?? 'refresh needed';
  }
  function retryable(delay: number | null, reason: string | null) {
    return delay !== null && Number.isFinite(delay) && delay >= 0 && delay <= 65 && reason !== 'daily_quota';
  }
  function wait(seconds: number, signal: AbortSignal) {
    return new Promise<boolean>((resolve) => {
      if (signal.aborted) return resolve(false);
      const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(true); }, seconds * 1000);
      function cancel() { clearTimeout(timer); resolve(false); }
      signal.addEventListener('abort', cancel, { once: true });
    });
  }
  async function request<T>(url: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    headers.set('accept', 'application/json');
    headers.set('x-leaf-account', p.data.user.id);
    const response = await fetch(url, { ...init, headers, signal: init?.method === 'POST' ? undefined : controller.signal });
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error('Session expired. Reload to sign in again.');
    const data: unknown = await response.json();
    if (!response.ok) {
      const result = data && typeof data === 'object' ? data : {};
      throw new RequestFailure(
        'message' in result && typeof result.message === 'string' ? result.message : 'The request could not be completed.',
        response.status,
        'retryAfter' in result && typeof result.retryAfter === 'number' ? result.retryAfter : null,
        'reason' in result && typeof result.reason === 'string' ? result.reason : null
      );
    }
    return data as T;
  }
  const writeHeaders = () => ({ 'content-type': 'application/json', 'x-leaf-account': p.data.user.id });
  function fetchFx() {
    if (fxRequest) return fxRequest;
    fxRequest = (async () => {
      try {
        const fx = await request<{ usdEur: number; asOf: string; stale: boolean }>('/investment-fx');
        if (!disposed) {
          usdEur = fx.usdEur;
          fxMessage = fx.stale ? `USD/EUR exchange rate is cached (as of ${fx.asOf}).` : '';
        }
      } catch (error) {
        if (!disposed) fxMessage = usdEur === null
          ? `USD/EUR exchange rate unavailable: ${readableError(error)}`
          : `Using an earlier USD/EUR rate; refresh failed: ${readableError(error)}`;
      }
    })().finally(() => { fxRequest = undefined; });
    return fxRequest;
  }
  async function fetchMarket(item: Stock, force = false) {
    const key = marketKey(item);
    const generation = (marketRequests.get(key) ?? 0) + 1;
    marketRequests.set(key, generation);
    marketLoading = { ...marketLoading, [key]: true };
    const query = new URLSearchParams({ symbol: item.symbol, exchange: item.exchange, currency: item.currency });
    if (force) query.set('refresh', '1');
    try {
      const data = await request<MarketData>(`/market?${query}`);
      if (disposed || (marketSuccesses.get(key) ?? 0) > generation) return null;
      marketSuccesses.set(key, generation);
      markets = { ...markets, [key]: data };
      if (marketRequests.get(key) === generation) {
        const errors = { ...marketErrors };
        delete errors[key];
        marketErrors = errors;
      }
      return data.stale && retryable(data.retryAfter, data.staleReason) ? data.retryAfter : null;
    } catch (error) {
      if (!disposed && marketRequests.get(key) === generation)
        marketErrors = { ...marketErrors, [key]: readableError(error) };
      return error instanceof RequestFailure && error.status === 429 && retryable(error.retryAfter, error.reason)
        ? error.retryAfter : null;
    } finally {
      if (!disposed && marketRequests.get(key) === generation)
        marketLoading = { ...marketLoading, [key]: false };
    }
  }
  async function observe() {
    try {
      const result = await request<{ points: HistoryPoint[] }>('/investment-history', {
        method: 'POST', headers: writeHeaders(), body: JSON.stringify({ date: dayKey() })
      });
      if (!disposed) { history = result.points; historyMessage = ''; }
    } catch {
      if (!disposed) historyMessage = 'Today’s observation is unavailable until complete current prices and exchange rates are available.';
    }
  }
  async function refresh(items: Stock[] = [...holdings, ...watchlist]) {
    if (refreshing) return;
    refreshing = true;
    refreshControl = new AbortController();
    const signal = refreshControl.signal;
    const unique = new Map(items.map((item) => [marketKey(item), item]));
    const queued: { item: Stock; retryAt: number; attempts: number }[] = [];
    try {
      for (const item of unique.values()) {
        if (disposed || signal.aborted) break;
        refreshStatus = `Checking ${item.symbol}…`;
        const delay = await fetchMarket(item);
        if (delay !== null) queued.push({ item, retryAt: Date.now() + delay * 1000, attempts: 0 });
      }
      if (!disposed && !signal.aborted) {
        if (items.length) await fetchFx();
        void observe();
      }
      for (const job of queued) {
        while (!disposed && !signal.aborted && job.attempts < 3) {
          const delay = retryWait(job.retryAt, Date.now());
          if (delay > 0) {
            refreshStatus = `Waiting for the market-data limit before refreshing ${job.item.symbol}…`;
            if (!await wait(delay, signal)) break;
          }
          refreshStatus = `Refreshing ${job.item.symbol}…`;
          const nextDelay = await fetchMarket(job.item, true);
          job.attempts++;
          if (nextDelay === null) break;
          job.retryAt = Date.now() + nextDelay * 1000;
        }
      }
      if (!disposed && !signal.aborted && queued.length) {
        await fetchFx();
        void observe();
      }
    } finally {
      if (!disposed) { refreshing = false; refreshStatus = ''; }
      refreshControl = undefined;
    }
  }
  async function load() {
    try {
      needsReload = await awaitInvestmentWrites();
      if (needsReload) message = 'Reload this page to verify your holdings before trying again.';
      const [positions, watched, observed] = await Promise.allSettled([
        request<{ holdings: Holding[] }>('/investments'),
        request<{ watchlist: WatchStock[] }>('/watchlist'),
        request<{ points: HistoryPoint[] }>('/investment-history')
      ]);
      if (disposed) return;
      if (positions.status === 'rejected') throw positions.reason;
      holdings = positions.value.holdings;
      if (watched.status === 'fulfilled') { watchlist = watched.value.watchlist; watchLoaded = true; }
      else message = `Watchlist unavailable: ${readableError(watched.reason)}`;
      if (observed.status === 'fulfilled') history = observed.value.points;
      else historyMessage = `Portfolio history unavailable: ${readableError(observed.reason)}`;
      loaded = true;
      loading = false;
      await refresh([...holdings, ...watchlist]);
    } catch (error) {
      if (!disposed) { message = readableError(error); loading = false; }
    }
  }
  onMount(() => {
    if (!p.data.demo) void load();
    return () => { disposed = true; controller.abort(); refreshControl?.abort(); };
  });
  function select(item: Stock) {
    selected = item;
    if (!markets[marketKey(item)] && !marketLoading[marketKey(item)]) {
      void fetchMarket(item).then(() => { if (!disposed && usdEur === null) void fetchFx(); });
    } else if (usdEur === null) void fetchFx();
  }
  function openStock(item?: Stock) {
    drawerOpen = true;
    if (item) {
      const watched = watchlist.find((entry) => marketKey(entry) === marketKey(item));
      select(!item.name && watched?.name ? { ...item, name: watched.name } : item);
    } else selected = undefined;
  }
  async function search(symbol: string) {
    const result = await request<{ results: SearchResult[] }>(`/stock-search?${new URLSearchParams({ symbol })}`);
    return result.results;
  }
  async function change(url: string, body: object) {
    if (saving || needsReload) {
      message = 'Reload to verify your saved data before trying again.';
      return false;
    }
    saving = true;
    message = '';
    try {
      const result = await investmentWrite(() => request<{ holdings?: Holding[]; watchlist?: WatchStock[] }>(url, {
        method: 'POST', headers: writeHeaders(), body: JSON.stringify(body)
      }));
      if (disposed) return true;
      if (result.holdings) holdings = result.holdings;
      if (result.watchlist) watchlist = result.watchlist;
      return true;
    } catch (error) {
      if (!disposed) {
        needsReload = true;
        message = `${readableError(error)} Reload this page to verify your saved data before trying again.`;
      }
      return false;
    } finally {
      if (!disposed) saving = false;
    }
  }
  async function save(holding: { symbol: string; exchange: string; currency: string; shares: number; averagePrice: number; id?: string; updatedAt?: string }) {
    const ok = await change('/investments', { action: 'save', holding });
    if (ok && !disposed) {
      if (!markets[marketKey(holding)]) {
        if (refreshing) void fetchMarket(holding).then(async () => { await fetchFx(); if (!disposed) await observe(); });
        else void refresh([holding]);
      } else void observe();
    }
    return ok;
  }
  async function remove(holding: Holding) {
    const ok = await change('/investments', { action: 'delete', id: holding.id, updatedAt: holding.updatedAt });
    if (ok && !disposed) void observe();
    return ok;
  }
  async function sell(sale: Sale) {
    const ok = await change('/investments', {
      action: 'sell', id: sale.id, updatedAt: sale.updatedAt, requestId: sale.requestId,
      shares: sale.quantity, unitPrice: sale.unitPrice, totalEur: sale.eurProceeds, date: sale.saleDate
    });
    if (ok) {
      if (!disposed) void observe();
      try { await invalidateAll(); }
      catch {
        const warning = 'Sale saved, but Budget could not refresh. Reload to see the transaction.';
        if (disposed) p.notice = warning;
        else message = warning;
      }
    }
    return ok;
  }
  async function watch(asset: Stock) {
    if (!watchLoaded) { message = 'Watchlist is unavailable. Reload before changing it.'; return false; }
    const ok = await change('/watchlist', { action: 'add', symbol: asset.symbol, exchange: asset.exchange, currency: asset.currency, name: asset.name || asset.symbol });
    if (ok && !disposed && !markets[marketKey(asset)]) {
      if (refreshing) void fetchMarket(asset);
      else void refresh([asset]);
    }
    return ok;
  }
  async function unwatch() {
    if (!selectedWatch) { message = 'This stock is no longer on your watchlist.'; return false; }
    return change('/watchlist', { action: 'remove', id: selectedWatch.id, updatedAt: selectedWatch.updatedAt });
  }
  function converted(amount: number, item: Stock, market?: MarketData) {
    if (item.currency === currency) return amount;
    if (item.currency === 'EUR') return displayValue(amount, 'EUR', 1, currency, usdEur);
    if (item.currency === 'USD' && usdEur !== null) return displayValue(amount, 'USD', usdEur, currency, usdEur);
    return market ? displayValue(amount, item.currency, market.eurRate, currency, usdEur) : null;
  }
  function price(amount: number | null) {
    return amount === null ? 'Unavailable' : money(amount);
  }
</script>

<div id="investments-view" class="budget-dashboard investments">
  {#if p.data.demo}
    <section class="budget-panel"><h2>Investments</h2><p class="budget-muted">Sign in to manage your portfolio. Market data is not available in preview mode.</p></section>
  {:else}
    <div class="investments-toolbar">
      <div class="investments-currency" role="group" aria-label="Display currency">
        <button type="button" aria-pressed={currency === 'USD'} onclick={(e) => slidePill(e.currentTarget, () => currency = 'USD')}>USD</button>
        <button type="button" aria-pressed={currency === 'EUR'} onclick={(e) => slidePill(e.currentTarget, () => currency = 'EUR')}>EUR</button>
      </div>
      <div class="investments-toolbar-actions">
        <button class="budget-button" onclick={() => refreshing ? refreshControl?.abort() : void refresh()} disabled={loading || (!refreshing && !holdings.length && !watchlist.length)}>{refreshing ? 'Stop refreshing' : 'Refresh prices'}</button>
        <button class="budget-button investments-find" onclick={() => openStock()} disabled={!loaded}>Find stock</button>
      </div>
    </div>
    {#if refreshStatus}<p class="investments-note" role="status">{refreshStatus}</p>{/if}
    {#if fxMessage}<p class="investments-note" role="status">{fxMessage}</p>{/if}
    {#if message}<p class="budget-error" role="alert">{message}</p>{/if}
    {#if loading}
      <p class="budget-muted" role="status">Loading your portfolio…</p>
    {:else if !loaded}
      <button class="budget-button" onclick={() => { loading = true; message = ''; void load(); }}>Retry loading portfolio</button>
    {:else}
      <div class="investments-totals">
        <div><span>Portfolio value</span><strong><Odometer value={convertedTotal === null ? '—' : money(convertedTotal)} /></strong></div>
        <div title="Unrealised gains exclude fees, dividends and historical currency changes. Prices may be delayed or cached."><span>Gain / Loss</span><strong class={{ 'investment-gain': convertedGain !== null && convertedGain >= 0, 'investment-loss': convertedGain !== null && convertedGain < 0 }}><Odometer value={convertedGain === null ? '—' : signed(convertedGain)} /></strong><small><Odometer value={total ? percent(total.percent) : ''} /></small></div>
      </div>
      <InvestmentChart title="Portfolio value" {currency} points={chart} empty="No observations yet. Open Investments when current prices are available to begin tracking." />
      {#if historyMessage}<p class="investments-note" role="status">{historyMessage}</p>{/if}
      <section class="investments-list">
        <div class="budget-panel-head"><h3>Portfolio</h3></div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the holdings.) -->
        <div class="investment-portfolio-scroll" role="region" aria-label="Portfolio holdings" tabindex="0">
        <div class="investment-portfolio-grid">
        {#each holdings as item (item.id)}
          {const data = $derived(markets[marketKey(item)])}
          {const invested = $derived(converted(item.shares * item.averagePrice, item, data))}
          {const value = $derived(data ? converted(item.shares * data.price, item, data) : null)}
          {const gain = $derived(value !== null && invested !== null ? value - invested : null)}
          <button type="button" class="investment-row investment-portfolio-row" onclick={() => openStock(item)}>
            <span class="investment-name"><strong>{item.symbol}</strong><small><Odometer value={item.shares} /> shares</small></span>
            <span><small>Stock price</small><strong><Odometer value={data ? price(converted(data.price, item, data)) : 'Unavailable'} /></strong></span>
            <span><small>Average price</small><strong><Odometer value={price(converted(item.averagePrice, item, data))} /></strong></span>
            <span title="Shares multiplied by average purchase price"><small>Total invested</small><strong><Odometer value={price(invested)} /></strong></span>
            <span><small>Value</small><strong><Odometer value={price(value)} /></strong></span>
            <span><small>Dividend yield</small><strong title={data?.dividendPercent == null ? 'Dividend data unavailable' : undefined}><Odometer value={data?.dividendPercent != null ? `${data.dividendPercent.toFixed(2)}%` : '—'} /></strong></span>
            <span><small>Last price update</small><strong>{data ? formatDate(data.asOf.slice(0, 10)) : 'Unavailable'}</strong>{#if data?.stale}<small>Cached: {staleLabel(data.staleReason)}</small>{/if}</span>
            <span class="investment-row-gain" title="Unrealised gain or loss; excludes fees, dividends and historical currency changes"><small>Gain / Loss</small><strong class={{ 'investment-gain': gain !== null && gain >= 0, 'investment-loss': gain !== null && gain < 0 }}><Odometer value={gain === null ? '—' : signed(gain)} /></strong>{#if gain !== null && invested !== null && invested > 0}<small><Odometer value={percent(gain / invested * 100)} /></small>{/if}</span>
          </button>
          {#if marketErrors[marketKey(item)]}<p class="budget-error" role="status">{marketErrors[marketKey(item)]}</p>{/if}
        {:else}
          <p class="budget-empty">No stocks in your portfolio.</p>
        {/each}
        </div>
        </div>
      </section>
      <section class="investments-list">
        <div class="budget-panel-head"><h3>Watchlist</h3></div>
        {#if !watchLoaded}<p class="budget-muted">Watchlist unavailable.</p>{:else}
          {#each watchlist as item (item.id)}
            {const data = $derived(markets[marketKey(item)])}
            <button type="button" class="investment-row investment-watch-row" onclick={() => openStock(item)}>
              <span class="investment-name"><strong>{item.symbol}</strong><small>{item.name || item.symbol}</small></span>
              <span><small>Stock price</small><strong><Odometer value={data ? price(converted(data.price, item, data)) : 'Unavailable'} /></strong></span>
              <span><small>Dividend yield</small><strong title={data?.dividendPercent == null ? 'Dividend data unavailable' : undefined}><Odometer value={data?.dividendPercent != null ? `${data.dividendPercent.toFixed(2)}%` : '—'} /></strong></span>
            </button>
            {#if marketErrors[marketKey(item)]}<p class="budget-error" role="status">{marketErrors[marketKey(item)]}</p>{/if}
          {:else}
            <p class="budget-empty">Your watchlist is empty.</p>
          {/each}
        {/if}
      </section>
      <InvestmentDrawer bind:open={drawerOpen} {currency} {usdEur} asset={selected} holding={selectedHolding}
        watched={!!selectedWatch} market={markets[selectedKey]} loading={!!marketLoading[selectedKey]}
        notice={message || marketErrors[selectedKey] || ''} {search} {select} {save} {sell} {watch} {unwatch} {remove} />
    {/if}
  {/if}
</div>
