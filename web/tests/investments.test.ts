import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { chartPoints, decimal, displayValue, investmentFormatter, marketKey, portfolio, position, retryWait, type Holding, type MarketData } from '../src/lib/investments';

const holding: Holding = {
  id: 'one', symbol: 'ABC', exchange: 'TEST', shares: 2.5, averagePrice: 10, currency: 'USD', updatedAt: 'v1'
};
const market: MarketData = {
  symbol: 'ABC', exchange: 'TEST', currency: 'USD', price: 12, asOf: '2026-12-24', asOfSource: 'timestamp',
  history: [{ date: '2026-12-24', close: 12 }, { date: '2026-12-23', close: 10 }],
  eurRate: 0.8, rateAsOf: '2026-12-24', rateFetchedAt: '2026-12-24T12:00:00Z',
  fetchedAt: '2026-12-24T12:00:00Z', stale: false, staleReason: null, retryAfter: null
};

test('positions and portfolio use fractional shares and current exchange rates', () => {
  assert.deepEqual(position(holding, market), {
    cost: 25, value: 30, gain: 5, percent: 20, eurValue: 24, eurCost: 20
  });
  assert.deepEqual(portfolio([holding], { [marketKey(holding)]: market }),
    { value: 24, cost: 20, gain: 4, percent: 20 });
  assert.equal(portfolio([holding], {}), null);
  assert.equal(portfolio([], {}), null);
  assert.equal(position({ ...holding, averagePrice: 0 }, market).percent, null);
});

test('portfolio includes every holding and converts each currency independently', () => {
  const second = { ...holding, id: 'two', symbol: 'DEF', currency: 'EUR', shares: 4, averagePrice: 5 };
  const secondMarket = { ...market, symbol: 'DEF', currency: 'EUR', price: 4, eurRate: 1 };
  const markets = { [marketKey(holding)]: market, [marketKey(second)]: secondMarket };
  assert.deepEqual(portfolio([holding, second], markets), {
    value: 40, cost: 40, gain: 0, percent: 0
  });
  assert.equal(portfolio([holding, second], { [marketKey(holding)]: market }), null);
});

test('chart orders dates and safely handles flat and single-point histories', () => {
  assert.equal(chartPoints(market.history), '0.00,185.00 1000.00,15.00');
  assert.equal(chartPoints([{ date: '2026-12-24', close: 12 }]), '500.00,100.00');
  assert.equal(chartPoints([]), '');
});

test('decimal inputs accept a dot or comma without accepting ambiguous values', () => {
  assert.equal(decimal('2,5'), 2.5);
  assert.equal(decimal('2.5'), 2.5);
  assert.equal(decimal('1,2.3'), null);
  assert.equal(decimal(''), null);
});

test('queued retries only wait for the remaining quota cooldown', () => {
  assert.equal(retryWait(70_000, 30_000), 40);
  assert.equal(retryWait(70_000, 80_000), 0);
});

test('display conversion respects native currency and unavailable USD rates', () => {
  assert.equal(displayValue(10, 'USD', 0.8, 'EUR', 0.8), 8);
  assert.equal(displayValue(10, 'EUR', 1, 'USD', 0.8), 12.5);
  assert.equal(displayValue(10, 'USD', 0.8, 'USD', null), 10);
  assert.equal(displayValue(10, 'EUR', 1, 'USD', null), null);
});

test('investment currency formatting uses a dollar sign and two decimal places', () => {
  assert.equal(investmentFormatter('USD').format(1234.567), '$1,234.57');
  assert.equal(investmentFormatter('EUR').format(1234.567), '€1,234.57');
});
