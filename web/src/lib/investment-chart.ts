export type InvestmentPoint = { date: string; value: number };
export type InvestmentRange = '1W' | '1M' | '1Y';

const DAY = 86_400_000;

function timestamp(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : null;
}

/** Calendar periods are inclusive and end on the supplied local calendar date. */
export function rangeStart(today: string, range: InvestmentRange): string | null {
  const time = timestamp(today);
  if (time === null) return null;
  if (range === '1W') return new Date(time - 7 * DAY).toISOString().slice(0, 10);
  const date = new Date(time);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() - (range === '1M' ? 1 : 12);
  const first = new Date(0);
  first.setUTCFullYear(year, month, 1);
  first.setUTCHours(0, 0, 0, 0);
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  first.setUTCDate(Math.min(date.getUTCDate(), last.getUTCDate()));
  return first.toISOString().slice(0, 10);
}

/** Invalid and future observations are discarded; the last observation wins for duplicate dates. */
export function investmentRange(
  points: InvestmentPoint[], range: InvestmentRange, now = new Date()
): InvestmentPoint[] {
  if (!Number.isFinite(now.getTime())) return [];
  const today = [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('-');
  const start = rangeStart(today, range);
  if (!start) return [];
  const byDate = new Map<string, InvestmentPoint>();
  for (const point of points) {
    if (timestamp(point.date) !== null && Number.isFinite(point.value) &&
      point.date >= start && point.date <= today)
      byDate.set(point.date, { date: point.date, value: point.value });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function investmentPlot(points: InvestmentPoint[]) {
  if (!points.length) return null;
  const times = points.map((point) => timestamp(point.date));
  if (times.some((time) => time === null)) return null;
  const start = times[0]!;
  const end = times[times.length - 1]!;
  if (times.some((time, index) => index > 0 && time! <= times[index - 1]!)) return null;
  if (points.some((point) => !Number.isFinite(point.value))) return null;
  const min = points.reduce((value, point) => Math.min(value, point.value), Infinity);
  const max = points.reduce((value, point) => Math.max(value, point.value), -Infinity);
  const span = max - min;
  if (!Number.isFinite(span)) return null;
  const plotted = points.map((point, index) => ({
    ...point,
    x: start === end ? 500 : 12 + (976 * (times[index]! - start)) / (end - start),
    y: span === 0 ? 100 : 180 - 160 * ((point.value - min) / span)
  }));
  // Blend short-term fluctuations without averaging across long gaps.
  const curve = plotted.map((point, index) => {
    if (index === 0 || index === plotted.length - 1 ||
        times[index]! - times[index - 1]! > 3 * DAY || times[index + 1]! - times[index]! > 3 * DAY)
      return { ...point, curveY: point.y };
    const previous = plotted[index - 1];
    const next = plotted[index + 1];
    const fraction = (point.x - previous.x) / (next.x - previous.x);
    const baseline = previous.y + (next.y - previous.y) * fraction;
    return { ...point, curveY: point.y * 0.8 + baseline * 0.2 };
  });
  const slopes = curve.slice(1).map((point, index) =>
    (point.curveY - curve[index].curveY) / (point.x - curve[index].x));
  const tangents = curve.map((_, index) => {
    if (index === 0) return slopes[0] ?? 0;
    if (index === curve.length - 1) return slopes[index - 1];
    const before = slopes[index - 1];
    const after = slopes[index];
    return before * after <= 0 ? 0 : 2 * before * after / (before + after);
  });
  const path = curve.reduce((result, point, index) => {
    if (!index) return `M ${point.x} ${point.curveY}`;
    const previous = curve[index - 1];
    const third = (point.x - previous.x) / 3;
    return `${result} C ${previous.x + third} ${previous.curveY + tangents[index - 1] * third}` +
      ` ${point.x - third} ${point.curveY - tangents[index] * third} ${point.x} ${point.curveY}`;
  }, '');
  const ticks = span === 0
    ? [{ value: min, y: 100 }]
    : [{ value: max, y: 20 }, { value: min + span / 2, y: 100 }, { value: min, y: 180 }];
  return {
    points: curve,
    ticks,
    path
  };
}

export function nearestInvestmentPoint(points: { x: number }[], x: number): number {
  if (!points.length) return -1;
  let left = 0;
  let right = points.length - 1;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if ((points[mid].x + points[mid + 1].x) / 2 < x) left = mid + 1;
    else right = mid;
  }
  return left;
}
