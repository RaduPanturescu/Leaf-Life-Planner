export interface TaskSlot {
  id: string;
  date: string;
  time: string;
  duration: number;
  completed: boolean;
}

export const TASK_SLOTS_MAX_BYTES = 1000000;
export const TASK_SLOTS_MAX_COUNT = 10000;

const uuid = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const fields = ['id', 'date', 'time', 'duration', 'completed'];

function civilDay(value: unknown): [number, number, number] | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1]) return;
  return [year, month, day];
}

function nextDay(value: string): string | undefined {
  const parts = civilDay(value);
  if (!parts) return;
  let [year, month, day] = parts;
  day++;
  if (!civilDay(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)) {
    day = 1;
    if (++month > 12) {
      month = 1;
      year++;
    }
  }
  if (year > 9999) return;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function validSlots(value: unknown): value is TaskSlot[] {
  if (!Array.isArray(value) || value.length > TASK_SLOTS_MAX_COUNT) return false;
  const ids = new Set<string>();
  for (const slot of value) {
    if (!slot || typeof slot !== 'object' || Array.isArray(slot)) return false;
    const keys = Reflect.ownKeys(slot);
    if (keys.length !== fields.length || !fields.every((field) => keys.includes(field))) return false;
    if (typeof slot.id !== 'string' || !uuid.test(slot.id) || ids.has(slot.id.toLowerCase()) ||
        !civilDay(slot.date) || typeof slot.time !== 'string' || !time.test(slot.time) ||
        !Number.isInteger(slot.duration) || slot.duration < 15 || slot.duration > 1440 ||
        typeof slot.completed !== 'boolean') return false;
    ids.add(slot.id.toLowerCase());
  }
  return true;
}

export function validateTaskSlots(value: string): boolean {
  if (typeof value !== 'string' || value.length > TASK_SLOTS_MAX_BYTES ||
      new TextEncoder().encode(value).length > TASK_SLOTS_MAX_BYTES) return false;
  try {
    return validSlots(JSON.parse(value));
  } catch {
    return false;
  }
}

export function parseTaskSlots(value?: string): TaskSlot[] {
  if (value === undefined) return [];
  if (!validateTaskSlots(value)) throw new Error('Invalid task slots or task slots limit exceeded');
  return JSON.parse(value) as TaskSlot[];
}

export function serializeTaskSlots(slots: TaskSlot[]): string {
  try {
    if (validSlots(slots)) {
      const value = JSON.stringify(slots);
      if (validateTaskSlots(value)) return value;
    }
  } catch {
    // Report serialization failures consistently with invalid slot data.
  }
  throw new Error('Invalid task slots or task slots limit exceeded');
}

export function taskSlotSegment(slot: TaskSlot, date: string):
  { start: number; end: number; continuesBefore: boolean; continuesAfter: boolean } | undefined {
  if (!civilDay(slot.date) || !civilDay(date) || !time.test(slot.time) ||
      !Number.isInteger(slot.duration) || slot.duration < 15 || slot.duration > 1440) return;
  const start = Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3));
  const end = start + slot.duration;
  if (date === slot.date)
    return { start, end: Math.min(end, 1440), continuesBefore: false, continuesAfter: end > 1440 };
  if (end > 1440 && date === nextDay(slot.date))
    return { start: 0, end: end - 1440, continuesBefore: true, continuesAfter: false };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareSlots(a: TaskSlot, b: TaskSlot): number {
  return compareText(a.date, b.date) || compareText(a.time, b.time) ||
    compareText(a.id.toLowerCase(), b.id.toLowerCase());
}

export function taskSlotNumber(slots: TaskSlot[], slot: TaskSlot): number {
  return 1 + slots.filter((other) => other.date === slot.date && compareSlots(other, slot) < 0).length;
}

export function taskSlotNumbers(slots: TaskSlot[]): Map<string, number> {
  const numbers = new Map<string, number>();
  let date: string | undefined;
  let number = 0;
  for (const slot of [...slots].sort(compareSlots)) {
    if (slot.date !== date) {
      date = slot.date;
      number = 0;
    }
    numbers.set(slot.id, ++number);
  }
  return numbers;
}
