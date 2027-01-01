import { expect, test, type Page } from '@playwright/test';

const stamp = '2026-12-24T16:00:00Z';
const ticker = () => `T${crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
const dateDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

async function providerFixtures(page: Page) {
  await page.route('**/stock-search?*', (route) => {
    const symbol = new URL(route.request().url()).searchParams.get('symbol');
    return route.fulfill({ json: { results: [{ symbol, name: `${symbol} company`, exchange: 'NASDAQ', currency: 'USD', type: 'Common Stock' }] } });
  });
  await page.route('**/market?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: {
      symbol: query.get('symbol'), exchange: query.get('exchange'), currency: query.get('currency'),
      price: 12, asOf: stamp, asOfSource: 'timestamp',
      history: [{ date: dateDaysAgo(3), close: 10 }, { date: dateDaysAgo(1), close: 12 }],
      eurRate: 0.8, rateAsOf: stamp, rateFetchedAt: stamp, fetchedAt: stamp,
      stale: false, staleReason: null, retryAfter: null, dividendPercent: null
    } });
  });
  await page.route('**/investment-fx', (route) => route.fulfill({ json: { usdEur: 0.8, asOf: stamp, stale: false } }));
  await page.route('**/investment-history', (route) => route.fulfill({ json: { points: [] } }));
}

async function navigate(page: Page, destination: 'Investments' | 'Budget' | 'Overview') {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('button', { name: destination, exact: true }).click();
}

async function findStock(page: Page, symbol: string) {
  await page.getByRole('button', { name: 'Find stock' }).click();
  const drawer = page.getByRole('dialog', { name: 'Stock details' });
  await drawer.getByLabel('Search stock ticker').fill(symbol);
  await drawer.getByRole('button', { name: 'Search', exact: true }).click();
  await drawer.getByRole('list', { name: 'Stock search results' }).getByRole('button', { name: new RegExp(symbol) }).click();
  await expect(drawer.getByRole('region', { name: 'Selected stock' })).toContainText(symbol);
  return drawer;
}

async function saveHolding(page: Page, symbol: string, shares = '2,5') {
  const drawer = await findStock(page, symbol);
  await drawer.getByLabel('Shares', { exact: true }).fill(shares);
  await drawer.getByLabel('Average purchase price (USD per share)').fill('10');
  await expect(drawer.getByRole('heading', { name: 'Add stock' })).toBeVisible();
  const add = drawer.getByRole('button', { name: 'Add stock', exact: true });
  await expect(add).toHaveCSS('background-color', 'rgb(22, 133, 111)');
  await expect(drawer.getByText('Up to 1 billion shares', { exact: false })).toHaveCount(0);
  await add.click();
  await expect(drawer.getByText('Holding added.')).toBeVisible();
  return drawer;
}

async function removeHolding(page: Page) {
  const drawer = page.getByRole('dialog', { name: 'Stock details' });
  const remove = drawer.getByRole('button', { name: 'Remove holding', exact: true });
  await expect(remove).toHaveCSS('background-color', 'rgb(181, 30, 61)');
  await expect(drawer.getByRole('button', { name: 'Record a sale' })).toHaveCSS('background-color', 'rgb(181, 30, 61)');
  await remove.click();
  await drawer.getByRole('button', { name: 'Yes, remove holding' }).click();
  await expect(drawer.getByText('Holding removed.')).toBeVisible();
}

for (const appearance of ['light', 'dark'] as const) {
  test(`fractional holding, watchlist, currency and stock chart on ${appearance} mobile`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: appearance });
    await providerFixtures(page);
    await page.goto('/');
    await navigate(page, 'Investments');
    const symbol = ticker();
    const drawer = await saveHolding(page, symbol);
    const selected = drawer.getByRole('region', { name: 'Selected stock' });
    await expect(selected).toContainText('$12.00');
    const chart = drawer.getByRole('region', { name: `${symbol} stock price` });
    const slider = chart.getByRole('slider', { name: `${symbol} stock price history` });
    await expect(slider).toHaveAttribute('aria-valuenow', '1');
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await expect(slider).toHaveAttribute('aria-valuetext', /\$10\.00/);
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', /\$12\.00/);
    await expect(chart.locator('.investment-history-chart-axis')).not.toContainText('US$');
    await expect(chart.getByText('Use arrow keys', { exact: false })).toHaveCount(0);
    await expect(selected.locator(':scope > p').filter({ hasText: /^\$12\.00$/ })).toHaveCount(0);
    await slider.click({ position: { x: 1, y: 5 } });
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await chart.getByRole('button', { name: '1W' }).click();
    await expect(chart.getByRole('button', { name: '1W' })).toHaveAttribute('aria-pressed', 'true');
    await drawer.getByRole('button', { name: 'Add to watchlist' }).click();
    await expect(drawer.getByText('Added to watchlist.')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    const portfolio = page.locator('.investments-list').filter({ has: page.getByRole('heading', { name: 'Portfolio', exact: true }) });
    const watchlist = page.locator('.investments-list').filter({ has: page.getByRole('heading', { name: 'Watchlist', exact: true }) });
    const holding = portfolio.getByRole('button').filter({ hasText: symbol });
    const watched = watchlist.getByRole('button').filter({ hasText: symbol });
    await expect(holding).toContainText('2.5 shares');
    await expect(holding).toContainText('$12.00');
    await expect(holding.locator('span').filter({ hasText: 'Dividend yield' })).toContainText('—');
    await expect(holding.locator('span').filter({ hasText: 'Total invested' })).toContainText('$25.00');
    await expect(holding.locator('span').filter({ hasText: 'Gain / Loss' })).toContainText('+$5.00');
    await expect(holding.locator('span').filter({ hasText: 'Last price update' })).toContainText('24 Dec 2026');
    const labels = await holding.locator(':scope > span > small:first-child').evaluateAll((nodes) =>
      nodes.map((node) => ({ top: node.getBoundingClientRect().top, height: node.getBoundingClientRect().height })));
    expect(new Set(labels.map((label) => label.top)).size).toBe(1);
    expect(new Set(labels.map((label) => label.height)).size).toBe(1);
    await expect(holding.locator(':scope > .investment-name')).toHaveCSS('text-align', 'left');
    const alignments = await holding.locator(':scope > span:not(.investment-name)').evaluateAll((nodes) =>
      nodes.map((node) => getComputedStyle(node).textAlign));
    expect(alignments).toEqual(Array(7).fill('center'));
    expect(await portfolio.getByRole('region', { name: 'Portfolio holdings' }).evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    await expect(portfolio).not.toHaveClass(/budget-panel/);
    await expect(watchlist).not.toHaveClass(/budget-panel/);
    await expect(page.getByRole('button', { name: 'Find stock' })).toHaveCSS('animation-name', 'none');
    expect(await page.getByRole('button', { name: 'Find stock' }).evaluate((button) => getComputedStyle(button, '::after').animationName)).toBe('none');
    await expect(watched).toBeVisible();
    await page.getByRole('group', { name: 'Display currency' }).getByRole('button', { name: 'EUR' }).click();
    await expect(holding).toContainText('€9.60');
    await expect(holding).toContainText('€8.00');
    await expect(holding.locator('span').filter({ hasText: 'Total invested' })).toContainText('€20.00');
    await expect(holding.locator('span').filter({ hasText: 'Gain / Loss' })).toContainText('+€4.00');
    await expect(watched).toContainText('€9.60');
    await page.getByRole('group', { name: 'Display currency' }).getByRole('button', { name: 'USD' }).click();
    await expect(holding).toContainText('$12.00');
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.reload();
    await navigate(page, 'Investments');
    await expect(holding).toContainText('2.5 shares');
    await expect(watched).toBeVisible();
    await holding.click();
    await expect(drawer.getByRole('region', { name: 'Selected stock' }).getByRole('heading', { name: `${symbol} company` })).toBeVisible();
    await drawer.getByRole('button', { name: 'Close stock details' }).click();
    await watched.click();
    await drawer.getByRole('button', { name: 'Remove from watchlist' }).click();
    await expect(drawer.getByText('Removed from watchlist.')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Add to watchlist' })).toBeVisible();
    await removeHolding(page);
    await drawer.getByRole('button', { name: 'Close stock details' }).click();
    await expect(holding).toHaveCount(0);
    await expect(watched).toHaveCount(0);
  });
}

test('stock prices use grouped numbers and two decimal places', async ({ page }) => {
  await providerFixtures(page);
  await page.route('**/market?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: {
      symbol: query.get('symbol'), exchange: query.get('exchange'), currency: query.get('currency'),
      price: 1234.567, asOf: stamp, asOfSource: 'timestamp',
      history: [{ date: dateDaysAgo(1), close: 1234.567 }],
      eurRate: 0.8, rateAsOf: stamp, rateFetchedAt: stamp, fetchedAt: stamp,
      stale: false, staleReason: null, retryAfter: null, dividendPercent: null
    } });
  });
  await page.goto('/');
  await navigate(page, 'Investments');
  expect(await page.getByRole('button', { name: 'Find stock' }).evaluate((button) => getComputedStyle(button, '::after').animationName)).toBe('investment-find-shine');
  const symbol = ticker();
  const drawer = await saveHolding(page, symbol);
  const chart = drawer.getByRole('region', { name: `${symbol} stock price` });
  await expect(chart.locator('.investment-history-chart-summary strong')).toHaveText('$1,234.57');
  await expect(chart.locator('.investment-history-chart-axis')).toContainText('$1,234.57');
  await drawer.getByRole('button', { name: 'Close stock details' }).click();
  const holding = page.locator('.investment-row').filter({ hasText: symbol });
  await expect(holding).toContainText('$1,234.57');
  await holding.click();
  await removeHolding(page);
});

test('portfolio value and gain follow the display currency', async ({ page }) => {
  await providerFixtures(page);
  const holding = {
    id: crypto.randomUUID(), symbol: 'AAA', exchange: 'NASDAQ', currency: 'USD',
    shares: 2.5, averagePrice: 10, updatedAt: '2026-12-24T16:00:00.000Z'
  };
  await page.route('**/investments', (route) => route.fulfill({ json: { holdings: [holding] } }));
  await page.route('**/watchlist', (route) => route.fulfill({ json: { watchlist: [] } }));
  await page.goto('/');
  await navigate(page, 'Investments');
  const totals = page.locator('.investments-totals');
  const value = totals.locator('div').filter({ hasText: 'Portfolio value' });
  const gain = totals.locator('div').filter({ hasText: 'Gain / Loss' });
  const currency = page.getByRole('group', { name: 'Display currency' });
  await expect(value.locator('strong')).toHaveText('$30.00');
  await expect(gain.locator('strong')).toHaveText('+$5.00');
  await expect(gain.locator('strong')).not.toHaveCSS('text-shadow', 'none');
  await expect(gain).toContainText('+20.00%');
  const positions = await totals.locator(':scope > div > strong').evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().top));
  expect(positions[0]).toBe(positions[1]);
  const rolls = await page.evaluate(async () => {
    const totals = document.querySelector('.investments-totals');
    const euro = document.querySelector<HTMLButtonElement>('.investments-currency button:nth-child(2)');
    if (!totals || !euro) throw new Error('Investment totals or currency selector missing');
    return new Promise<boolean>((resolve) => {
      const observer = new MutationObserver((mutations) => {
        if (mutations.some((mutation) => mutation.attributeName === 'data-old')) {
          observer.disconnect();
          clearTimeout(timeout);
          resolve(true);
        }
      });
      observer.observe(totals, { subtree: true, attributes: true });
      const timeout = setTimeout(() => { observer.disconnect(); resolve(false); }, 2000);
      euro.click();
    });
  });
  expect(rolls).toBe(true);
  await expect(value.locator('strong')).toHaveText('€24.00');
  await expect(gain.locator('strong')).toHaveText('+€4.00');
  await expect(gain).toContainText('+20.00%');
  await currency.getByRole('button', { name: 'USD' }).click();
  await expect(value.locator('strong')).toHaveText('$30.00');
  await expect(gain.locator('strong')).toHaveText('+$5.00');
});

test('currency switch stretches like the budget switch and respects reduced motion', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      if (this.classList.contains('budget-pill-marker') &&
          (this.parentElement?.classList.contains('investments-currency') ||
           this.parentElement?.classList.contains('budget-chart-switch'))) {
        this.parentElement.dataset.pillFrames = JSON.stringify(keyframes);
        this.parentElement.dataset.pillDuration = String(typeof options === 'object' ? options?.duration : options);
        this.parentElement.dataset.pillCount = String(Number(this.parentElement.dataset.pillCount || 0) + 1);
      }
      return animate.call(this, keyframes, options);
    };
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await providerFixtures(page);
  await page.goto('/');
  await navigate(page, 'Investments');
  const group = page.getByRole('group', { name: 'Display currency' });
  const usd = group.getByRole('button', { name: 'USD' });
  const eur = group.getByRole('button', { name: 'EUR' });
  await expect(usd).toHaveAttribute('aria-pressed', 'true');
  await eur.focus();
  await page.keyboard.press('Enter');
  await expect(eur).toBeFocused();
  await expect(eur).toHaveAttribute('aria-pressed', 'true');
  await expect(group).toHaveAttribute('data-pill-count', '1');
  await expect(group).toHaveAttribute('data-pill-duration', '360');
  const frames = JSON.parse((await group.getAttribute('data-pill-frames'))!) as { left: string; width: string; offset: number }[];
  expect(frames.map((frame) => frame.offset)).toEqual([0, 0.48, 1]);
  expect(parseFloat(frames[1].width)).toBeGreaterThan(parseFloat(frames[0].width));
  expect(parseFloat(frames[2].left)).toBeGreaterThan(parseFloat(frames[0].left));
  await usd.click();
  await expect(usd).toHaveAttribute('aria-pressed', 'true');
  await expect(group).toHaveAttribute('data-pill-count', '2');
  await expect(group.locator('.budget-pill-marker')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await eur.click();
  await expect(eur).toHaveAttribute('aria-pressed', 'true');
  await expect(group).toHaveAttribute('data-pill-count', '2');
  await expect(group.locator('.budget-pill-marker')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await group.evaluate((element) => {
    const buttons = element.querySelectorAll<HTMLButtonElement>('button');
    buttons[0].click();
    buttons[1].click();
    buttons[0].click();
  });
  await expect(usd).toHaveAttribute('aria-pressed', 'true');
  await expect(group.locator('.budget-pill-marker')).toHaveCount(0);

  await navigate(page, 'Budget');
  const budgetSwitch = page.getByRole('group', { name: 'Budget chart view' });
  const monthly = budgetSwitch.getByRole('button', { name: 'Monthly flow' });
  await monthly.click();
  await expect(monthly).toHaveAttribute('aria-pressed', 'true');
  await expect(budgetSwitch).toHaveAttribute('data-pill-count', '1');
  await expect(budgetSwitch).toHaveAttribute('data-pill-duration', '360');
  await expect(budgetSwitch.locator('.budget-pill-marker')).toHaveCount(0);
});

test('individual positions show cost, value and coloured gains without inventing missing prices', async ({ page }) => {
  await providerFixtures(page);
  const updatedAt = '2026-12-24T16:00:00.000Z';
  const holdings = [
    { id: crypto.randomUUID(), symbol: 'LOSS', exchange: 'NASDAQ', currency: 'USD', shares: 2, averagePrice: 15, updatedAt },
    { id: crypto.randomUUID(), symbol: 'FREE', exchange: 'NASDAQ', currency: 'USD', shares: 2, averagePrice: 0, updatedAt },
    { id: crypto.randomUUID(), symbol: 'NOQUOTE', exchange: 'NASDAQ', currency: 'USD', shares: 2, averagePrice: 10, updatedAt }
  ];
  await page.route('**/investments', (route) => route.fulfill({ json: { holdings } }));
  await page.route('**/watchlist', (route) => route.fulfill({ json: { watchlist: [] } }));
  await page.route('**/market?*', (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get('symbol') === 'NOQUOTE') return route.fulfill({ status: 503, json: { message: 'Price unavailable.' } });
    return route.fulfill({ json: {
      symbol: query.get('symbol'), exchange: 'NASDAQ', currency: 'USD', price: 12, asOf: stamp,
      asOfSource: 'timestamp', history: [], eurRate: 0.8, rateAsOf: stamp, rateFetchedAt: stamp,
      fetchedAt: stamp, stale: false, staleReason: null, retryAfter: null, dividendPercent: null
    } });
  });
  await page.goto('/');
  await navigate(page, 'Investments');
  const loss = page.locator('.investment-row').filter({ has: page.getByText('LOSS', { exact: true }) });
  await expect(loss.locator('span').filter({ hasText: 'Total invested' })).toContainText('$30.00');
  await expect(loss.locator('span').filter({ hasText: /^Value/ })).toContainText('$24.00');
  const lossGain = loss.locator('.investment-row-gain');
  await expect(lossGain).toContainText('-$6.00');
  await expect(lossGain).toContainText('-20.00%');
  await expect(lossGain.locator('strong')).toHaveClass(/investment-loss/);
  const free = page.locator('.investment-row').filter({ hasText: 'FREE' });
  await expect(free.locator('.investment-row-gain')).toContainText('+$24.00');
  await expect(free.locator('.investment-row-gain')).not.toContainText('%');
  await expect(free.locator('.investment-row-gain strong')).toHaveClass(/investment-gain/);
  const missing = page.locator('.investment-row').filter({ hasText: 'NOQUOTE' });
  await expect(missing.locator('span').filter({ hasText: 'Total invested' })).toContainText('$20.00');
  await expect(missing.locator('.investment-row-gain')).toContainText('—');
  await expect(page.getByText('Unrealised gains exclude fees', { exact: false })).toHaveCount(0);
  await expect(page.locator('p').filter({ hasText: 'Smoothed line; selected values' })).toHaveCount(0);
});

test('a late stale USD quote cannot replace the independent USD/EUR rate', async ({ page }) => {
  await providerFixtures(page);
  const updatedAt = '2026-12-24T16:00:00.000Z';
  const holdings = [
    { id: crypto.randomUUID(), symbol: 'EURO', exchange: '', currency: 'EUR', shares: 1, averagePrice: 8, updatedAt },
    { id: crypto.randomUUID(), symbol: 'USCO', exchange: '', currency: 'USD', shares: 2, averagePrice: 10, updatedAt }
  ];
  await page.route('**/investments', (route) => route.fulfill({ json: { holdings } }));
  await page.route('**/watchlist', (route) => route.fulfill({ json: { watchlist: [] } }));
  let releaseQuote!: () => void;
  const quoteGate = new Promise<void>((resolve) => { releaseQuote = resolve; });
  let quoteStarted!: () => void;
  const quotePending = new Promise<void>((resolve) => { quoteStarted = resolve; });
  let releaseSecondFx!: () => void;
  const secondFxGate = new Promise<void>((resolve) => { releaseSecondFx = resolve; });
  let fxCalls = 0;
  await page.route('**/investment-fx', async (route) => {
    fxCalls++;
    if (fxCalls > 1) await secondFxGate;
    await route.fulfill({ json: { usdEur: 0.8, asOf: stamp, stale: false } });
  });
  await page.route('**/market?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const usd = query.get('symbol') === 'USCO';
    if (usd) { quoteStarted(); await quoteGate; }
    await route.fulfill({ json: {
      symbol: query.get('symbol'), exchange: '', currency: usd ? 'USD' : 'EUR',
      price: usd ? 12 : 10, asOf: stamp, asOfSource: 'timestamp',
      history: [{ date: dateDaysAgo(1), close: usd ? 12 : 10 }],
      eurRate: usd ? 0.5 : 1, rateAsOf: usd ? '2026-01-01T00:00:00Z' : stamp,
      rateFetchedAt: usd ? '2026-01-01T00:00:00Z' : stamp, fetchedAt: stamp,
      stale: usd, staleReason: usd ? 'daily_quota' : null, retryAfter: null, dividendPercent: null
    } });
  });
  try {
    await page.goto('/');
    await navigate(page, 'Investments');
    await quotePending;
    const eurRow = page.locator('.investment-row').filter({ hasText: 'EURO' });
    const usdRow = page.locator('.investment-row').filter({ hasText: 'USCO' });
    const currency = page.getByRole('group', { name: 'Display currency' });
    await currency.getByRole('button', { name: 'EUR' }).click();
    await eurRow.click();
    const drawer = page.getByRole('dialog', { name: 'Stock details' });
    await expect(drawer.getByRole('region', { name: 'Selected stock' })).toContainText('€10.00');
    await drawer.getByRole('button', { name: 'Close stock details' }).click();
    await currency.getByRole('button', { name: 'USD' }).click();
    await expect(eurRow.locator('span').filter({ hasText: 'Stock price' })).toContainText('$12.50');
    expect(fxCalls).toBe(1);
    await currency.getByRole('button', { name: 'EUR' }).click();
    await expect(currency.getByRole('button', { name: 'EUR' })).toHaveAttribute('aria-pressed', 'true');
    releaseQuote();
    // Keep the post-refresh FX request pending so it cannot hide a quote overwriting the first rate.
    await expect(usdRow).toContainText('Cached: daily limit reached');
    await expect(usdRow.locator('span').filter({ hasText: 'Stock price' })).toContainText('€9.60');
    await expect(page.locator('.investments-totals').locator('div').filter({ hasText: 'Portfolio value' }).locator('strong')).toHaveText('€29.20');
    await usdRow.click();
    await expect(drawer.getByRole('region', { name: 'Selected stock' })).toContainText('€9.60');
    await drawer.getByRole('button', { name: 'Close stock details' }).click();
    await currency.getByRole('button', { name: 'USD' }).click();
    await expect(eurRow.locator('span').filter({ hasText: 'Stock price' })).toContainText('$12.50');
    await expect(usdRow.locator('span').filter({ hasText: 'Stock price' })).toContainText('$12.00');
    await expect(page.locator('.investments-totals').locator('div').filter({ hasText: 'Portfolio value' }).locator('strong')).toHaveText('$36.50');
  } finally {
    releaseQuote();
    releaseSecondFx();
  }
});

test('sale records actual EUR proceeds and date in Budget', async ({ page }) => {
  await providerFixtures(page);
  await page.goto('/');
  await navigate(page, 'Investments');
  const symbol = ticker();
  const drawer = await saveHolding(page, symbol);
  await drawer.getByRole('button', { name: 'Record a sale' }).click();
  await drawer.getByLabel('Shares sold').fill('3');
  await drawer.getByLabel('Actual sale price (native USD per share)').fill('13,25');
  await drawer.getByLabel('Actual euro proceeds (EUR)').fill('7,43');
  await drawer.getByRole('button', { name: 'Confirm sale' }).click();
  await expect(drawer.getByRole('alert')).toContainText('no more than your available shares');
  await drawer.getByLabel('Shares sold').fill('0,75');
  const date = dateDaysAgo(1);
  await drawer.getByLabel('Sale date').fill(date);
  const saleRequest = page.waitForRequest((request) => request.url().endsWith('/investments') && request.method() === 'POST' && request.postDataJSON().action === 'sell');
  await drawer.getByRole('button', { name: 'Confirm sale' }).click();
  expect((await saleRequest).postDataJSON()).toMatchObject({ action: 'sell', shares: '0.75', unitPrice: '13.25', totalEur: '7.43', date });
  await expect(drawer.getByText('Sale recorded.')).toBeVisible();
  await expect(drawer.getByLabel('Shares', { exact: true })).toHaveValue('1.75');
  await removeHolding(page);
  await drawer.getByRole('button', { name: 'Close stock details' }).click();
  await navigate(page, 'Budget');
  const dashboard = page.locator('.budget-dashboard');
  if ((await dashboard.getAttribute('data-month')) !== date.slice(0, 7))
    await page.getByRole('button', { name: 'Previous budget month' }).click();
  const showAll = page.getByRole('button', { name: 'Show all recent transactions' });
  if (await showAll.isVisible()) await showAll.click();
  const transaction = page.locator('.budget-transaction').filter({ hasText: `Sale of 0.75 ${symbol}` });
  await expect(transaction).toContainText(date);
  await expect(transaction).toContainText('+€7.43');
  await expect(transaction).toContainText('Investment sale');
  await page.reload();
  await navigate(page, 'Budget');
  if ((await dashboard.getAttribute('data-month')) !== date.slice(0, 7))
    await page.getByRole('button', { name: 'Previous budget month' }).click();
  if (await showAll.isVisible()) await showAll.click();
  await expect(transaction).toContainText('+€7.43');
  await expect(transaction).toContainText(date);
  await transaction.getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByRole('dialog');
  page.once('dialog', (confirmation) => confirmation.accept());
  await editor.locator('.showcase-delete').dispatchEvent('click');
  await expect(editor).toBeHidden();
  await expect(transaction).toHaveCount(0);
});

test('a sale finishing after navigation updates Budget without reloading', async ({ page }) => {
  await providerFixtures(page);
  await page.goto('/');
  await navigate(page, 'Investments');
  const symbol = ticker();
  const drawer = await saveHolding(page, symbol, '1');
  await drawer.getByRole('button', { name: 'Record a sale' }).click();
  await drawer.getByLabel('Shares sold').fill('1');
  await drawer.getByLabel('Actual sale price (native USD per share)').fill('13.25');
  await drawer.getByLabel('Actual euro proceeds (EUR)').fill('7.43');
  const date = dateDaysAgo(1);
  await drawer.getByLabel('Sale date').fill(date);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const saleStarted = new Promise<void>((resolve) => { started = resolve; });
  await page.route('**/investments', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST' || request.postDataJSON().action !== 'sell') return route.continue();
    started();
    await gate;
    await route.continue();
  });
  try {
    await drawer.getByRole('button', { name: 'Confirm sale' }).click();
    await saleStarted;
    // The modal is busy, so dispatch the navigation just as in the pending-save test.
    await page.locator('#nav button[data-view="budget"]').dispatchEvent('click');
    const dashboard = page.locator('.budget-dashboard');
    await expect(dashboard).toHaveAttribute('data-month', /^\d{4}-\d{2}$/);
    if ((await dashboard.getAttribute('data-month')) !== date.slice(0, 7))
      await page.getByRole('button', { name: 'Previous budget month' }).click();
    await expect(dashboard).toHaveAttribute('data-month', date.slice(0, 7));
    const before = Number(await dashboard.getAttribute('data-income'));
    const transaction = page.locator('.budget-transaction').filter({ hasText: `Sale of 1 ${symbol}` });
    await expect(transaction).toHaveCount(0);
    const response = page.waitForResponse((result) =>
      result.url().endsWith('/investments') && result.request().method() === 'POST' &&
      result.request().postDataJSON().action === 'sell'
    );
    release();
    expect((await response).ok()).toBe(true);
    await expect(dashboard).toHaveAttribute('data-income', String(before + 743));
    const showAll = page.getByRole('button', { name: 'Show all recent transactions' });
    if (await showAll.isVisible()) await showAll.click();
    await expect(transaction).toContainText(date);
    await expect(transaction).toContainText('+€7.43');
    await expect(transaction).toContainText('Investment sale');
    await transaction.getByRole('button', { name: 'Edit' }).click();
    const editor = page.getByRole('dialog');
    page.once('dialog', (confirmation) => confirmation.accept());
    await editor.locator('.showcase-delete').dispatchEvent('click');
    await expect(editor).toBeHidden();
    await expect(transaction).toHaveCount(0);
    await expect(dashboard).toHaveAttribute('data-income', String(before));
  } finally {
    release();
  }
});

test('provider failures leave saved holdings available', async ({ page }) => {
  await providerFixtures(page);
  await page.route('**/market?*', (route) => route.fulfill({ status: 503, json: { message: 'Market data is not configured.' } }));
  await page.goto('/');
  await navigate(page, 'Investments');
  const symbol = ticker();
  const drawer = await saveHolding(page, symbol, '1');
  await expect(drawer).toContainText('Market data is not configured.');
  await expect(drawer).toContainText('Market data unavailable.');
  await drawer.getByRole('button', { name: 'Close stock details' }).click();
  const holding = page.locator('.investment-row').filter({ hasText: symbol });
  await expect(holding).toContainText('Unavailable');
  await holding.click();
  await removeHolding(page);
});

test('preview does not silently persist investments', async ({ page }) => {
  await page.goto('/?preview=1');
  await navigate(page, 'Investments');
  await expect(page.getByText('Market data is not available in preview mode.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find stock' })).toHaveCount(0);
});

test('an uncertain save requires reload before retrying', async ({ page }) => {
  await providerFixtures(page);
  await page.goto('/');
  await navigate(page, 'Investments');
  const symbol = ticker();
  const drawer = await findStock(page, symbol);
  await drawer.getByLabel('Shares', { exact: true }).fill('1');
  await drawer.getByLabel('Average purchase price (USD per share)').fill('10');
  await page.route('**/investments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const saved = await route.fetch();
    expect(saved.ok()).toBe(true);
    await route.fulfill({ status: 503, json: { message: 'Connection interrupted.' } });
  }, { times: 1 });
  await drawer.getByRole('button', { name: 'Add stock', exact: true }).click();
  const alert = page.locator('#investments-view > .budget-error[role="alert"]');
  await expect(alert).toContainText('Reload this page to verify your saved data');
  let retries = 0;
  await page.route('**/investments', (route) => {
    if (route.request().method() === 'POST') retries++;
    return route.continue();
  });
  await drawer.getByRole('button', { name: 'Add stock', exact: true }).click();
  await expect(alert).toContainText('Reload to verify your saved data before trying again.');
  expect(retries).toBe(0);
  await page.reload();
  await navigate(page, 'Investments');
  const holding = page.locator('.investment-row').filter({ hasText: symbol });
  await expect(holding).toHaveCount(1);
  await holding.click();
  await removeHolding(page);
});

test('navigating away while saving waits for the pending write', async ({ page }) => {
  await providerFixtures(page);
  await page.goto('/');
  await navigate(page, 'Investments');
  const symbol = ticker();
  const drawer = await findStock(page, symbol);
  await drawer.getByLabel('Shares', { exact: true }).fill('1');
  await drawer.getByLabel('Average purchase price (USD per share)').fill('10');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let started!: () => void;
  const requestStarted = new Promise<void>((resolve) => { started = resolve; });
  await page.route('**/investments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    started();
    await gate;
    await route.continue();
  }, { times: 1 });
  await drawer.getByRole('button', { name: 'Add stock', exact: true }).click();
  await requestStarted;
  // The modal cannot be dismissed while saving; navigate as an external route change.
  await page.locator('#nav button[data-view="calendar"]').dispatchEvent('click');
  await navigate(page, 'Investments');
  await expect(page.getByText('Loading your portfolio…')).toBeVisible();
  release();
  const holding = page.locator('.investment-row').filter({ hasText: symbol });
  await expect(holding).toHaveCount(1);
  await holding.click();
  await removeHolding(page);
});

test('cached quotes appear before stale and rate-limited stocks refresh', async ({ page }) => {
  await providerFixtures(page);
  const saved = ['AAA', 'BBB'].map((symbol) => ({
    id: crypto.randomUUID(), symbol, exchange: '', currency: 'USD',
    shares: 1, averagePrice: 10, updatedAt: '2026-12-24T16:00:00.000Z'
  }));
  await page.route('**/investments', (route) => route.fulfill({ json: { holdings: saved } }));
  await page.route('**/watchlist', (route) => route.fulfill({ json: { watchlist: [] } }));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const calls: string[] = [];
  await page.route('**/market?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const symbol = query.get('symbol');
    const refresh = query.get('refresh') === '1';
    calls.push(`${symbol}:${refresh}`);
    if (symbol === 'BBB' && !refresh)
      return route.fulfill({ status: 429, json: { message: 'Minute limit reached.', reason: 'minute_quota', retryAfter: 0 } });
    if (refresh) await gate;
    await route.fulfill({ json: {
      symbol, exchange: '', currency: 'USD', price: refresh ? 12 : 11,
      asOf: stamp, asOfSource: 'last_quote_at', history: [], eurRate: 0.8,
      rateAsOf: stamp, rateFetchedAt: stamp, fetchedAt: stamp, stale: !refresh,
      staleReason: refresh ? null : 'cache_expired', retryAfter: refresh ? null : 0
    } });
  });
  await page.goto('/');
  await navigate(page, 'Investments');
  const first = page.locator('.investment-row').filter({ hasText: 'AAA' });
  const second = page.locator('.investment-row').filter({ hasText: 'BBB' });
  await expect(first).toContainText('Cached: refresh needed');
  await expect(first).toContainText('$11.00');
  await expect(page.getByText('Minute limit reached.')).toBeVisible();
  release();
  await expect(first).toContainText('$12.00');
  await expect(second).toContainText('$12.00');
  await expect(page.getByRole('button', { name: 'Refresh prices' })).toBeVisible();
  expect(calls).toEqual(['AAA:false', 'BBB:false', 'AAA:true', 'BBB:true']);
});
