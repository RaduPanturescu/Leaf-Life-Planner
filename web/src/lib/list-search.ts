import { formatDate } from './domain';
import { displayName, recordFacts, showcaseFacts } from './fields';
import type { Item } from './model';

export function matchesListSearch(item: Item, query: string) {
  if (!query) return true;
  const values = [
    displayName(item),
    item.title,
    item.notes,
    item.date,
    item.date && formatDate(item.date),
    item.date && formatDate(item.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    item.details.entity_type === 'activity' ? item.details.activity_type || 'other' : undefined,
    item.kind === 'medication' && item.details.doses_per_day
      ? item.details.doses_per_day + ' times per day'
      : undefined,
    ...recordFacts(item).map(([, value]) => value),
    ...showcaseFacts(item, true).map(([, value]) => value)
  ];
  return values.some((value) => typeof value === 'string' && value.toLocaleLowerCase().includes(query));
}
