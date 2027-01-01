import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { flightStats } from '../src/lib/flight-stats';

test('flight journal statistics count segments and directional routes', () => {
  const stats = flightStats([
    { date: '2026-03-01', origin: 'BUD', destination: 'LHR', airline: 'Air Leaf' },
    { date: '2026-03-02', origin: 'bud', destination: 'lhr', airline: 'air leaf' },
    { date: '2027-01-01', origin: 'LHR', destination: 'BUD', airline: '' }
  ]);
  assert.equal(stats.total, 3);
  assert.deepEqual(stats.airlines, [{ label: 'Air Leaf', count: 2 }, { label: 'Unknown airline', count: 1 }]);
  assert.deepEqual(stats.years, [{ label: '2026', count: 2 }, { label: '2027', count: 1 }]);
  assert.equal(stats.airports.length, 2);
  assert.deepEqual(stats.routes.map((route) => route.count), [2, 1]);
  assert.equal(stats.routes[0].label, 'BUD → LHR');
});

test('empty journal has no fabricated statistics', () => {
  assert.deepEqual(flightStats([]), { total: 0, airlines: [], airports: [], years: [], routes: [] });
});
