import { day, dayKey, ongoingSlots, shift } from './domain';
import type { Draft, Item } from './model';
import { serializeTaskSlots, type TaskSlot } from './ongoing';

export type OverdueTask = { item: Item; date: string; slot?: TaskSlot };

export function overdueTasks(items: Item[], today: string, dismissed: ReadonlySet<string>): OverdueTask[] {
  const cutoff = shift(today, -2);
  const result: OverdueTask[] = [];
  for (const item of items) {
    if (item.kind !== 'todo' || item.completed || dismissed.has(item.id)) continue;
    if (item.date) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(item.date) && dayKey(day(item.date)) === item.date && item.date <= cutoff)
        result.push({ item, date: item.date });
    } else {
      try {
        const slot = ongoingSlots(item).filter((entry) => !entry.completed && entry.date <= cutoff)
          .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.id.localeCompare(b.id))[0];
        if (slot) result.push({ item, date: slot.date, slot });
      } catch {
        // Malformed legacy slot data must never be rewritten by a reminder.
      }
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.item.id.localeCompare(b.item.id));
}

export function rescheduleOverdue(entry: OverdueTask, today: string): Partial<Draft> {
  if (!overdueTasks([entry.item], today, new Set()).some((current) =>
    current.date === entry.date && current.slot?.id === entry.slot?.id))
    throw new Error('This task changed. Reload before continuing.');
  if (!entry.slot) return { date: today };
  return {
    details: {
      ...entry.item.details,
      task_slots: serializeTaskSlots(ongoingSlots(entry.item).map((slot) =>
        slot.id === entry.slot!.id ? { ...slot, date: today } : slot))
    }
  };
}
