import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  investmentPlot, investmentRange, nearestInvestmentPoint, rangeStart
} from '../src/lib/investment-chart';

test('calendar ranges end today and clamp month and leap-year ends', () => {
  assert.equal(rangeStart('2027-03-31', '1M'), '2027-02-28');
  assert.equal(rangeStart('2028-03-31', '1M'), '2028-02-29');
  assert.equal(rangeStart('2028-02-29', '1Y'), '2027-02-28');
  assert.equal(rangeStart('2027-01-03', '1W'), '2026-12-27');
  assert.equal(rangeStart('2027-02-30', '1M'), null);
  const points = [
    { date: '2027-02-27', value: 1 },
    { date: '2027-02-28', value: 2 },
    { date: '2027-03-31', value: 3 }
  ];
  const now = new Date(2027, 2, 31, 12);
  assert.deepEqual(investmentRange(points, '1M', now), points.slice(1));
  assert.deepEqual(investmentRange(points, '1W', now), [points[2]]);
});

test('only actual valid observations in the local calendar range are used, sorted and deduplicated', () => {
  const points = [
    { date: '2026-01-08', value: 8 },
    { date: '2026-01-01', value: 1 },
    { date: '2026-01-03', value: 3 },
    { date: '2026-01-03', value: 4 },
    { date: '2026-01-05', value: NaN },
    { date: '2026-02-30', value: 6 },
    { date: '2026-01-09', value: 9 }
  ];
  const now = new Date(2026, 0, 8, 23, 59);
  const result = investmentRange(points, '1M', now);
  assert.deepEqual(result, [
    { date: '2026-01-01', value: 1 },
    { date: '2026-01-03', value: 4 },
    { date: '2026-01-08', value: 8 }
  ]);
  assert.deepEqual(points[1], { date: '2026-01-01', value: 1 });
  assert.deepEqual(investmentRange([], '1Y', now), []);
  assert.equal(investmentPlot([]), null);
});

test('stale and future histories never appear as current observations', () => {
  const now = new Date(2027, 0, 8, 0, 1);
  const points = [
    { date: '2026-01-07', value: 10 },
    { date: '2026-12-31', value: 11 },
    { date: '2027-01-09', value: 12 }
  ];
  assert.deepEqual(investmentRange(points, '1W', now), []);
  assert.deepEqual(investmentRange(points, '1M', now), [points[1]]);
  assert.deepEqual(investmentRange(points, '1Y', now), [points[1]]);
  assert.deepEqual(investmentRange(points, '1Y', new Date(NaN)), []);
});

test('plot uses real calendar spacing and linear numerical axis without invented points', () => {
  const points = [
    { date: '2026-01-01', value: -10 },
    { date: '2026-01-03', value: 0 },
    { date: '2026-01-08', value: 30 }
  ];
  const plot = investmentPlot(points)!;
  assert.equal(plot.points.length, 3);
  assert.equal(plot.points[0].x, 12);
  assert.equal(plot.points[2].x, 988);
  assert.ok(Math.abs((plot.points[1].x - 12) / 976 - 2 / 7) < 1e-12);
  assert.deepEqual(plot.points.map((point) => point.y), [180, 140, 20]);
  assert.deepEqual(plot.ticks, [{ value: 30, y: 20 }, { value: 10, y: 100 }, { value: -10, y: 180 }]);
  assert.equal((plot.path.match(/[MC]/g) ?? []).length, points.length);
  assert.deepEqual(plot.points.map((point) => point.curveY), plot.points.map((point) => point.y));
  assert.equal(nearestInvestmentPoint(plot.points, plot.points[1].x), 1);
  assert.equal(nearestInvestmentPoint(plot.points, -10), 0);
  assert.equal(nearestInvestmentPoint(plot.points, 2000), 2);
  assert.equal(nearestInvestmentPoint([], 0), -1);
});

test('one observation and flat histories have finite centered values', () => {
  const point = { date: '2026-04-04', value: 12.5 };
  const single = investmentPlot([point])!;
  assert.deepEqual(single.points, [{ ...point, x: 500, y: 100, curveY: 100 }]);
  assert.deepEqual(single.ticks, [{ value: 12.5, y: 100 }]);
  assert.equal(single.path, 'M 500 100');
  const flat = investmentPlot([point, { date: '2026-04-10', value: 12.5 }])!;
  assert.deepEqual(flat.points.map((item) => item.y), [100, 100]);
  assert.equal(flat.ticks.length, 1);
  assert.equal(investmentPlot([point, point]), null);
});

test('curves lightly smooth nearby fluctuations while retaining the actual values', () => {
  const points = [
    { date: '2026-01-01', value: 10 },
    { date: '2026-01-02', value: 20 },
    { date: '2026-01-03', value: 10 },
    { date: '2026-01-10', value: 30 }
  ];
  const plot = investmentPlot(points)!;
  assert.deepEqual(plot.points.map((point) => point.value), points.map((point) => point.value));
  assert.equal(plot.points[0].curveY, plot.points[0].y);
  assert.ok(plot.points[1].curveY > plot.points[1].y);
  assert.equal(plot.points[2].curveY, plot.points[2].y);
  assert.equal(plot.points[3].curveY, plot.points[3].y);
  assert.match(plot.path, /^M .+ C .+ C .+ C /);
  assert.deepEqual(points.map((point) => point.value), [10, 20, 10, 30]);
});
