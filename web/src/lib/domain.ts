import { loanOccurrences, type Instalment } from './loans';
import { cardExpiry } from './budget';
import type { Item, Details } from './model';
import { validTaskDuration } from './time';
import { parseTaskSlots, taskSlotNumbers, taskSlotSegment, type TaskSlot } from './ongoing';
/** Format a civil day without converting through UTC. */
export function dayKey(d = new Date()) {
  return [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')
  ].join('-');
}
export function day(s: string) {
  return new Date(s + 'T12:00:00');
}
export function shift(s: string, n: number) {
  const d = day(s);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
export function monthAt(s: string, n = 0) {
  const d = day(s.slice(0, 7) + '-01');
  d.setMonth(d.getMonth() + n);
  return dayKey(d);
}
export function formatDate(
  s: string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
) {
  return day(s).toLocaleDateString('en-GB', options);
}
/** Store yearless birthdays as a valid leap-year date while retaining unchanged legacy dates. */
export function birthdayDate(month: string, date: string, original?: string | null) {
  if (!/^(0[1-9]|1[0-2])$/.test(month) || !/^(0[1-9]|[12]\d|3[01])$/.test(date)) return null;
  const value = `2000-${month}-${date}`;
  if (dayKey(day(value)) !== value) return null;
  return original?.slice(5) === value.slice(5) ? original : value;
}
/** February 29 birthdays are observed on February 28 in non-leap years. */
export function birthdayOccurrence(date: string, year: string) {
  const target = year + date.slice(4);
  return target.endsWith('-02-29') && shift(year + '-02-28', 1) !== target
    ? year + '-02-28'
    : target;
}
export function birthdayOrder(items: Item[], today: string) {
  const dated: Item[] = [],
    undated: Item[] = [];
  for (const item of items) {
    const date = item.date;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && birthdayDate(date.slice(5, 7), date.slice(8)))
      dated.push(item);
    else undated.push(item);
  }
  dated.sort((a, b) => a.date!.slice(5).localeCompare(b.date!.slice(5)));
  const year = today.slice(0, 4);
  const upcoming = dated.findIndex((item) => birthdayOccurrence(item.date!, year) >= today);
  const wraps = dated.length > 0 && upcoming === -1;
  const next = dated[wraps ? 0 : upcoming];
  const previous = dated.length > 1 ? dated[(wraps || upcoming === 0 ? dated.length : upcoming) - 1] : undefined;
  return {
    items: [...dated, ...undated],
    markerIndex: next ? (wraps ? dated.length : upcoming) : -1,
    next,
    previous,
    nextDate: next
      ? birthdayOccurrence(next.date!, wraps ? String(Number(year) + 1).padStart(4, '0') : year)
      : undefined,
    wraps
  };
}
export interface Occurrence {
  item: Item;
  date: string;
  title: string;
  derived: boolean;
  birthday?: boolean;
  installment?: Instalment;
  completed?: boolean;
  next?: boolean;
  continuation?: boolean;
  slot?: TaskSlot;
  number?: number;
  total?: number;
}

const slotCache = new WeakMap<Item, { value: string | undefined; slots: TaskSlot[]; numbers: Map<string, number> }>();
export function ongoingSlots(item: Item): TaskSlot[] {
  if (item.kind !== 'todo' || item.date) return [];
  const cached = slotCache.get(item);
  if (cached && cached.value === item.details.task_slots) return cached.slots;
  const slots = parseTaskSlots(item.details.task_slots);
  slotCache.set(item, { value: item.details.task_slots, slots, numbers: taskSlotNumbers(slots) });
  return slots;
}

/** Project a timed task onto one civil day, independently of daylight-saving changes. */
export function taskSegment(item: Item, date: string):
  { start: number; end: number; continuesBefore: boolean; continuesAfter: boolean } | undefined {
  const validDay = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && dayKey(day(value)) === value;
  const { time, duration } = item.details;
  if (item.kind !== 'todo' || !item.date || !time || !duration ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !validTaskDuration(duration) ||
      !validDay(item.date) || !validDay(date))
    return undefined;
  const length = Number(duration);
  const [hours, minutes] = time.split(':').map(Number);
  const start = hours * 60 + minutes;
  const end = start + length;
  if (date === item.date)
    return { start, end: Math.min(end, 1440), continuesBefore: false, continuesAfter: end > 1440 };
  if (end > 1440 && date === shift(item.date, 1))
    return { start: 0, end: end - 1440, continuesBefore: true, continuesAfter: false };
  return undefined;
}

/** Index long loan schedules once per snapshot, outside the per-day calendar loop. */
export function installmentIndex(items: Item[]) {
  const byDay = new Map<string, Map<string, Occurrence>>();
  for (const entry of loanOccurrences(items)) {
    const bucket = byDay.get(entry.date) ?? new Map<string, Occurrence>();
    bucket.set(entry.item.id, entry);
    byDay.set(entry.date, bucket);
  }
  return byDay;
}
export function calendarGroup(kind: Item['kind']) {
  if (kind === 'event' || kind === 'anniversary') return kind;
  return kind === 'todo' || kind === 'shopping' ? 'todo' : 'admin';
}
export function occurrenceGroup(entry: Occurrence) {
  return entry.birthday ? 'anniversary' : calendarGroup(entry.item.kind);
}
export function occurrenceCompleted(entry: Occurrence) {
  return entry.item.kind !== 'event' && (entry.completed ?? entry.item.completed);
}
/** Clearing completes open dated entries. Recurrences and payments use their own actions. */
export function completable(items: Item[], start: string, end = start) {
  const previous = shift(start, -1);
  return items.filter(
    (i) =>
      !i.completed &&
      ((!!i.date && ((i.date >= start && i.date <= end) ||
        (i.kind === 'todo' && i.date === previous && !!taskSegment(i, start)?.continuesBefore))) ||
        (i.kind === 'todo' && !i.date && ongoingSlots(i).some((slot) =>
          !slot.completed && ((slot.date >= start && slot.date <= end) ||
            (slot.date === previous && !!taskSlotSegment(slot, start)?.continuesBefore))))) &&
      !['event', 'anniversary', 'medication', 'budget', 'loan'].includes(i.kind) &&
      i.details.entity_type !== 'record' &&
      !i.details.budget_type
  );
}
/** Expirations are projected from the document. Anniversaries repeat annually. */
export function calendarEntries(
  items: Item[],
  date: string,
  payments = installmentIndex(items)
): Occurrence[] {
  const rows: Occurrence[] = [];
  for (const item of items) {
    const d = item.details;
    const add = (title: string, derived = false, birthday = false) =>
      rows.push({ item, date, title, derived, ...(birthday ? { birthday, completed: false } : {}) });
    if (item.kind === 'loan') {
      const installment = payments.get(date)?.get(item.id);
      if (installment) rows.push(installment);
    } else if (item.kind === 'budget') {
      if (cardExpiry(item) === date) add(item.title + ' expires', true);
    } else if (item.kind === 'medication') {
      if (
        item.date === date ||
        (d.recurrence === 'daily' &&
          item.date &&
          date >= item.date &&
          (!d.end_date || date <= d.end_date))
      )
        add(item.title, true);
    } else if (d.entity_type === 'record') {
      if (item.kind === 'pet' && d.birthday && /^\d{4}-\d{2}-\d{2}$/.test(d.birthday) &&
          birthdayDate(d.birthday.slice(5, 7), d.birthday.slice(8)) &&
          birthdayOccurrence(d.birthday, date.slice(0, 4)) === date)
        add(item.title + "'s birthday", true, true);
      if (item.kind === 'document' && d.expiry_date) {
        if (d.expiry_date === date) add(item.title + ' expires', true);
        if (Number(d.reminder_days) > 0 && shift(d.expiry_date, -Number(d.reminder_days)) === date)
          add(item.title + ' renewal reminder', true);
      }
    } else if (item.kind === 'todo' && !item.date) {
      const slots = ongoingSlots(item);
      const numbers = slotCache.get(item)!.numbers;
      for (const slot of slots) {
        const segment = taskSlotSegment(slot, date);
        if (segment) rows.push({
          item, date, title: item.title, derived: false, slot,
          ...(slots.length > 1 ? { number: numbers.get(slot.id), total: slots.length } : {}),
          completed: slot.completed,
          ...(segment.continuesBefore ? { continuation: true } : {})
        });
      }
      if (!slots.length && item.completed && d.ongoing_completed_on === date)
        rows.push({ item, date, title: item.title, derived: false, completed: true });
    } else if (item.kind === 'anniversary' && item.date) {
      if (birthdayOccurrence(item.date, date.slice(0, 4)) === date) add(item.title);
    } else if (item.date === date) add(item.title);
    else if (item.kind === 'todo' && taskSegment(item, date)?.continuesBefore)
      rows.push({ item, date, title: item.title, derived: false, continuation: true });
  }
  return rows;
}
export function todoGroups(items: Item[], today: string) {
  const open = items.filter((i) => !i.completed);
  const dates = new Set(open.flatMap((i) => (i.date ? [i.date] : [])));
  const future = [...dates].filter((d) => d > today);
  if (future.length) dates.add(shift(today, 1));
  const groups = [
    today,
    ...[...dates].filter((d) => d > today).sort(),
    ...[...dates].filter((d) => d < today).sort()
  ];
  return groups
    .map((d) => ({
      label:
        d === today
          ? 'Today'
          : d === shift(today, 1)
            ? 'Tomorrow'
            : (d < today ? 'Overdue · ' : '') +
              formatDate(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      items: open.filter((i) => i.date === d)
    }))
    .concat({ label: 'Ongoing', items: open.filter((i) => !i.date) })
    .filter((g) => g.items.length || ['Today', 'Tomorrow'].includes(g.label));
}
/** Exact cents for new transactions. Older decimal amounts are rounded only on read. */
export function cents(v?: string, legacy = false) {
  if (!v?.trim()) return null;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(v)) {
    const n = Number(v);
    return legacy && n >= 0 && n <= 1e12 ? Math.round(n * 100) : null;
  }
  const [a, b = ''] = v.split('.'),
    n = Number(a) * 100 + Number(b.padEnd(2, '0'));
  return n <= (legacy ? 1e14 : 1e11) ? n : null;
}
export function isTransaction(i: Item) {
  return (
    i.kind === 'budget' &&
    i.details.budget_type !== 'card' &&
    (i.details.direction === 'income' || i.details.direction === 'expense') &&
    cents(i.details.amount, !i.details.budget_type) !== null
  );
}
export function totals(items: Item[], month: string) {
  let income = 0,
    expense = 0;
  const breakdown: Record<string, number> = {};
  for (const i of items.filter((i) => i.date?.startsWith(month.slice(0, 7)) && isTransaction(i))) {
    const d = i.details,
      n = cents(d.amount, !d.budget_type)!,
      key = d.category || 'other';
    if (d.direction === 'income') income += n;
    else {
      expense += n;
      breakdown[key] = (breakdown[key] || 0) + n;
    }
  }
  return { income, expense, net: income - expense, breakdown };
}
const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});
/** Budget amounts are stored in cents. */
export const euro = (n: number) => currency.format(n / 100);
export function payment(d: Details) {
  const p = Number(d.principal),
    r = Number(d.interest) / 1200,
    n = Math.round(Number(d.years) * 12) + Number(d.term_months || 0);
  return p > 0 && r >= 0 && n > 0 ? (r === 0 ? p / n : (p * r) / -Math.expm1(-n * Math.log1p(r))) : null;
}
export const GB = 1e9;
export const size = (n: number) =>
  n >= GB
    ? (n / GB).toFixed(2) + ' GB'
    : n >= 1e6
      ? (n / 1e6).toFixed(2) + ' MB'
      : Math.ceil(n / 1000) + ' KB';
export function storageRate(early: boolean, now = new Date()) {
  return now.toISOString().slice(0, 10) < (early ? '2027-03-15' : '2027-01-01') ? 0.015 : 0.0185;
}
/** Steady full month at this volume assuming no other buckets. Cloudflare rounds up per GB-month. */
export function storageCost(bytes: number, rate: number) {
  return (
    '$' +
    (
      Math.round((Math.max(0, Math.ceil(bytes / GB) - 10) * Math.round(rate * 10000)) / 100) / 100
    ).toFixed(2)
  );
}
