import { categories, type Draft, type Item } from './model';
import { cents, isTransaction, monthAt, shift, euro, formatDate } from './domain';

export const cardLabels = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  revolut: 'Revolut',
  bancontact: 'Bancontact'
} as const;
const expiryFormat = /^(?:20\d{2}|2100)-(0[1-9]|1[0-2])$/;
const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'EUR',
  notation: 'compact',
  maximumFractionDigits: 2
});
export const axisMoney = (value: number) => compact.format(value / 100);

const customCategoryPrefix = 'custom:';
export function customCategory(value: string) {
  const name = value.trim();
  return name ? customCategoryPrefix + name : 'other';
}
export function categoryLabel(value = 'other') {
  if (value.startsWith(customCategoryPrefix)) return value.slice(customCategoryPrefix.length);
  return Object.hasOwn(categories, value) ? categories[value as keyof typeof categories] : value;
}
function validCategory(value?: string) {
  if (!value) return false;
  if (Object.hasOwn(categories, value)) return true;
  if (!value.startsWith(customCategoryPrefix)) return false;
  const name = value.slice(customCategoryPrefix.length);
  return (
    !!name &&
    name === name.trim() &&
    !/[\x00-\x1f\x7f-\x9f]/.test(name) &&
    new TextEncoder().encode(name).length <= 200
  );
}

/** A negative opening balance represents debt. Reject fractions smaller than one cent. */
export function signedCents(value?: string) {
  if (typeof value !== 'string') return null;
  const n = cents(value.replace(/^[+-]/, ''));
  return n === null ? null : value.startsWith('-') ? -n : n;
}

/** Never collect a card number or security code. Only nicknames are stored. */
export function validNickname(value: string) {
  const name = value.trim();
  return (
    !!name &&
    !/^\d+$/.test(name) &&
    !name.split(/[^0-9 -]/).some((part) => (part.match(/\d/g) || []).length >= 3)
  );
}

/** Shared validator for structured budget forms and server writes. Legacy cards may lack expiry or brand. */
export function validBudget(item: Draft) {
  const d = item.details;
  if (item.kind !== 'budget' || item.notes || item.completed) return false;
  const only = (...fields: string[]) =>
    Object.keys(d).every((k) => k === 'budget_type' || fields.includes(k));
  switch (d.budget_type) {
    case 'transaction':
      return (
        only('amount', 'direction', 'category') &&
        !!item.date &&
        !!cents(d.amount) &&
        (d.direction === 'income' || d.direction === 'expense') &&
        validCategory(d.category)
      );
    case 'net_worth':
      return only('amount') && !!item.date && signedCents(d.amount) !== null;
    case 'card':
      return (
        only('brand', 'expiry_month', 'limit', 'debt') &&
        item.date === null &&
        validNickname(item.title) &&
        cents(d.debt) !== null &&
        !!cents(d.limit) &&
        (d.brand === undefined || Object.hasOwn(cardLabels, d.brand)) &&
        (d.expiry_month === undefined || expiryFormat.test(d.expiry_month))
      );
    default:
      return false;
  }
}

/** Cards expire on the final civil day of their expiry month. */
export function cardExpiry(item: Item) {
  const expiry = item.details.expiry_month;
  return item.kind === 'budget' &&
    item.details.budget_type === 'card' &&
    expiry &&
    expiryFormat.test(expiry)
    ? shift(monthAt(expiry + '-01', 1), -1)
    : null;
}

/** Deterministic decorative digits generated solely from the nickname. */
export function sampleNumber(title: string) {
  let seed = 0;
  for (const ch of title) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const digits = Array.from({ length: 12 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return String(seed % 10);
  }).join('');
  return `0000 ${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`;
}

export type Point = { x: number; y: number };
export function smoothPath(points: Point[]) {
  if (!points.length) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      mid = (a.x + b.x) / 2;
    path += ` C ${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`;
  }
  return path;
}

export interface Balance {
  date: string;
  value: number;
}
/** Opening balance precedes transactions on the same day. Later points are end-of-day balances. */
export function worthSeries(
  items: Item[],
  baseline: Item | undefined,
  start: string,
  end: string
): Balance[] {
  const initial = signedCents(baseline?.details.amount);
  if (initial === null || !baseline?.date || baseline.date > end || start > end) return [];
  const from = baseline.date > start ? baseline.date : start;
  const days = new Map<string, number>();
  let total = initial;
  for (const item of items) {
    if (!item.date || item.date < baseline.date || item.date > end || !isTransaction(item)) continue;
    const delta =
      cents(item.details.amount, !item.details.budget_type)! *
      (item.details.direction === 'income' ? 1 : -1);
    if (item.date < from) total += delta;
    else days.set(item.date, (days.get(item.date) ?? 0) + delta);
  }
  const series = [{ date: from, value: total }];
  for (const date of [...days.keys()].sort()) {
    total += days.get(date)!;
    series.push({ date, value: total });
  }
  if (series.at(-1)!.date !== end) series.push({ date: end, value: total });
  return series;
}

/** Centre the scale on the latest balance. Distinguish day-one deposits from the opening point. */
export function worthPlot(series: Balance[]) {
  if (!series.length) return;
  const first = series[0],
    last = series.at(-1)!;
  const firstMs = Date.parse(first.date),
    lastMs = Date.parse(last.date);
  const magnitude = Math.abs(last.value);
  const base = magnitude < 100000 ? 10000 : magnitude < 1000000 ? 25000 : 100000;
  const distance = series.reduce((max, p) => Math.max(max, Math.abs(p.value - last.value)), 0);
  const step = base * Math.max(1, Math.ceil(distance / (3 * base)));
  const y = (value: number) => 130 - ((value - last.value) * 40) / step;
  const ticks = Array.from({ length: 7 }, (_, i) => {
    const value = last.value + (i - 3) * step;
    return { value, y: y(value) };
  });
  const points = series.map((point) => ({
    ...point,
    x: lastMs === firstMs ? 500 : 6 + ((Date.parse(point.date) - firstMs) / (lastMs - firstMs)) * 988,
    y: y(point.value)
  }));
  const sameDayStart = series[1]?.date === first.date;
  if (sameDayStart) {
    if (firstMs === lastMs) {
      points[0].x = 480;
      points[1].x = 520;
    } else points[1].x = Math.min(points[2]?.x ?? 994, 14);
  }
  const labels = (firstMs === lastMs ? [firstMs] : [firstMs, (firstMs + lastMs) / 2, lastMs]).map((ms) =>
    new Date(ms).toLocaleDateString('en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    })
  );
  const path = smoothPath(points),
    latest = points.at(-1)!;
  return {
    points,
    ticks,
    path,
    labels,
    latest,
    sameDayStart,
    area: `${path} L ${latest.x} 260 L ${points[0].x} 260 Z`
  };
}

/** Monthly closing balances for screen readers. Bound extreme legacy date spans. */
export function worthDescription(points: Balance[]) {
  const lines: string[] = [];
  let i = 0;
  const end = points.at(-1)!.date.slice(0, 7);
  for (
    let date = monthAt(points[0].date);
    date.slice(0, 7) <= end && lines.length < 1200;
    date = monthAt(date, 1)
  ) {
    while (i + 1 < points.length && points[i + 1].date.slice(0, 7) <= date.slice(0, 7)) i++;
    lines.push(formatDate(date, { month: 'short', year: 'numeric' }) + ': ' + euro(points[i].value));
    if (date.slice(0, 7) === end) break;
  }
  return lines.join('; ');
}
