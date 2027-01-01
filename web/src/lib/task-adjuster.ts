import { dayKey, ongoingSlots } from './domain';
import type { Item } from './model';
import type { TaskSlot } from './ongoing';

const minute = (date: string, time: string) => Date.parse(`${date}T${time}:00Z`) / 60000;

/** Times are civil calendar minutes, matching the calendar's day and duration model. */
export function taskAdjustment(items: Item[], item: Item, slot: TaskSlot, now: Date):
  { kind: 'early' | 'too_long' } | { kind: 'adjusted'; slots: Map<string, TaskSlot[]>; date: string } {
  const date = dayKey(now);
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const finish = minute(date, time);
  const start = minute(slot.date, slot.time);
  const elapsed = finish - start;
  if (elapsed < 0) return { kind: 'early' };
  if (elapsed > 1440) return { kind: 'too_long' };

  const slots = new Map<string, TaskSlot[]>();
  const indexes = new Map<string, Map<string, TaskSlot>>();
  const getSlot = (current: Item, id: string) => {
    let index = indexes.get(current.id);
    if (!index) {
      const value = ongoingSlots(current).map((entry) => ({ ...entry }));
      slots.set(current.id, value);
      index = new Map(value.map((entry) => [entry.id, entry]));
      indexes.set(current.id, index);
    }
    const value = index.get(id);
    if (!value) throw new Error('This scheduled occurrence no longer exists.');
    return value;
  };
  const completed = getSlot(item, slot.id);
  completed.duration = Math.max(1, elapsed);
  completed.completed = true;

  const overlapping = items.flatMap((current) =>
    ongoingSlots(current)
      .filter((entry) => !entry.completed && !(current.id === item.id && entry.id === slot.id))
      .map((entry) => ({ current, entry, start: minute(entry.date, entry.time) }))
      .filter((entry) => entry.start >= start)
  ).sort((a, b) => a.start - b.start || a.entry.id.localeCompare(b.entry.id));

  let cursor = start + completed.duration;
  for (const { current, entry, start: originalStart } of overlapping) {
    if (originalStart >= finish && originalStart >= cursor) break;
    cursor = Math.max(cursor, originalStart);
    const adjusted = getSlot(current, entry.id);
    const shifted = new Date(cursor * 60000).toISOString();
    if (shifted.length !== 24) throw new Error('The adjusted schedule exceeds the supported date range.');
    adjusted.date = shifted.slice(0, 10);
    adjusted.time = shifted.slice(11, 16);
    cursor += adjusted.duration;
  }
  return { kind: 'adjusted', slots, date };
}
