export interface Holding {
  id: string;
  symbol: string;
  exchange: string;
  shares: number;
  averagePrice: number;
  currency: string;
  updatedAt: string;
}

export interface Stock {
  symbol: string;
  exchange: string;
  currency: string;
  name?: string;
}

export interface WatchStock extends Stock {
  id: string;
  updatedAt: string;
}

export interface MarketData {
  symbol: string;
  exchange: string;
  currency: string;
  price: number;
  asOf: string;
  asOfSource: string;
  history: { date: string; close: number }[];
  eurRate: number;
  rateAsOf: string | null;
  rateFetchedAt: string | null;
  fetchedAt: string;
  stale: boolean;
  staleReason: string | null;
  retryAfter: number | null;
  dividendPercent?: number | null;
}

export function marketKey(item: Pick<Holding, 'symbol' | 'exchange' | 'currency'>) {
  return [item.symbol, item.exchange, item.currency].map((s) => s.trim().toUpperCase()).join('|');
}

export function retryWait(retryAt: number, now: number) {
  return Math.max(0, (retryAt - now) / 1000);
}

export function investmentFormatter(currency: string) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency, currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}

/** Convert through EUR; never assume a missing exchange rate is one. */
export function displayValue(
  amount: number,
  source: string,
  eurRate: number,
  destination: 'USD' | 'EUR',
  usdEur: number | null
) {
  if (source === destination) return amount;
  if (!Number.isFinite(eurRate) || eurRate <= 0) return null;
  const euros = amount * eurRate;
  if (destination === 'EUR') return euros;
  return usdEur !== null && Number.isFinite(usdEur) && usdEur > 0 ? euros / usdEur : null;
}

export function position(holding: Holding, market: MarketData) {
  const cost = holding.shares * holding.averagePrice;
  const value = holding.shares * market.price;
  const gain = value - cost;
  return { cost, value, gain, percent: cost ? gain / cost * 100 : null,
    eurValue: value * market.eurRate, eurCost: cost * market.eurRate };
}

export function portfolio(holdings: Holding[], markets: Record<string, MarketData>) {
  if (!holdings.length || holdings.some((holding) => !markets[marketKey(holding)])) return null;
  const totals = holdings.reduce((sum, holding) => {
    const item = position(holding, markets[marketKey(holding)]);
    return { value: sum.value + item.eurValue, cost: sum.cost + item.eurCost };
  }, { value: 0, cost: 0 });
  const gain = totals.value - totals.cost;
  return { ...totals, gain, percent: totals.cost ? gain / totals.cost * 100 : null };
}

export function chartPoints(history: MarketData['history']) {
  const points = [...history].sort((a, b) => a.date.localeCompare(b.date));
  if (!points.length) return '';
  const min = Math.min(...points.map((point) => point.close));
  const max = Math.max(...points.map((point) => point.close));
  return points.map((point, index) => {
    const x = points.length === 1 ? 500 : index * 1000 / (points.length - 1);
    const y = max === min ? 100 : 185 - (point.close - min) / (max - min) * 170;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

export function decimal(value: string) {
  const text = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const amount = Number(text);
  return Number.isFinite(amount) ? amount : null;
}
