import type { Details, Draft, Item } from './model';
import { formatDate } from './domain';

/** Shared editor and record-card vocabulary. Older flat entries retain a distinct field set. */
export type Field = [keyof Details, string, ('text' | 'date' | 'number' | 'time')?, number?, number?];
export function fields(i: Draft): Field[] {
  const d = i.details;
  if (d.entity_type === 'activity') return [];
  switch (i.kind) {
    case 'event':
      return [
        ['time', 'Time', 'time'],
        ['location', 'Location']
      ];
    case 'shopping':
      return [['quantity', 'Quantity']];
    case 'vehicle':
      return d.entity_type
        ? [
            ['make', 'Brand'],
            ['model', 'Model'],
            ['registration', 'Registration'],
            ['year', 'Year'],
            ['mileage', 'Mileage (km)', 'number', 0, 1e8]
          ]
        : [
            ['vehicle', 'Vehicle / registration'],
            ['mileage', 'Mileage (km)', 'number', 0, 1e8],
            ['record_type', 'Record type']
          ];
    case 'pet':
      return d.entity_type
        ? [
            ['breed', 'Breed'],
            ['color', 'Color'],
            ['birthday', 'Birthday', 'date']
          ]
        : [
            ['pet_name', 'Pet name'],
            ['breed', 'Type / breed']
          ];
    case 'document': {
      const names: Field[] = [
        ['document_type', 'Document type'],
        ['reference', 'Reference']
      ];
      if (d.entity_type)
        names.push(
          ['issued_date', 'Issue date', 'date'],
          ['expiry_date', 'Expiry date', 'date'],
          ['reminder_days', 'Reminder days before expiry (0 = none)', 'number', 0, 3650]
        );
      return names;
    }
    case 'budget':
      return [['amount', 'Amount (€)', 'number', 0]];
    default:
      return [];
  }
}

export const recordNames = { vehicle: 'vehicle', document: 'document', pet: 'pet' } as const;
export const petChecks = [
  ['neutered', 'Neutered'],
  ['chipped', 'Chipped']
] as const;

export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [
    hours && `${hours} ${hours === 1 ? 'hour' : 'hours'}`,
    remainder && `${remainder} ${remainder === 1 ? 'minute' : 'minutes'}`
  ].filter(Boolean).join(' ');
}

export function displayName(item: Item) {
  return item.kind === 'anniversary' ? item.details.person?.trim() || item.title : item.title;
}

/** Record body uses raw dates. Keep reminder configuration in the full details screen. */
export function recordFacts(record: Item) {
  const facts: [string, string][] = [];
  const details = record.details;
  if (details.vehicle) facts.push(['Vehicle name', details.vehicle]);
  if (details.pet_name) facts.push(['Pet name', details.pet_name]);
  for (const [key, label] of fields(record)) {
    const value = details[key];
    if (key !== 'reminder_days' && value) facts.push([label, value]);
  }
  if (record.kind === 'pet')
    for (const [key, label] of petChecks) {
      if (details[key] !== undefined) facts.push([label, details[key] === 'true' ? 'Yes' : 'No']);
    }
  return facts;
}

const factLabels: Record<string, string> = {
  person: 'Person',
  gift_ideas: 'Gift ideas',
  list: 'List',
  activity_type: 'Type',
  doses_per_day: 'Doses per day',
  end_date: 'End date',
  recurrence: 'Repeats',
  issued_date: 'Issue date',
  expiry_date: 'Expiry date',
  reminder_days: 'Reminder days before expiry',
  vehicle: 'Vehicle',
  make: 'Brand',
  pet_name: 'Pet name'
};
const internal = new Set(['entity_type', 'parent_id', 'photo', 'receipts', 'history_locked', 'task_slots', 'ongoing_completed_on', 'ongoing_completed_slot']);
/** Project user-facing metadata only. File links are rendered from authenticated IDs separately. */
export function showcaseFacts(item: Item, canComplete: boolean) {
  const facts: [string, string][] = [];
  const { kind, date, details, completed, priority, title, notes } = item;
  if (kind === 'vehicle' && details.entity_type === 'record') {
    for (const [key, label] of [
      ['make', 'Brand'],
      ['model', 'Model'],
      ['year', 'Year'],
      ['mileage', 'Mileage']
    ] as const) {
      const value = details[key];
      if (value) facts.push([label, value]);
    }
    return facts;
  }
  if (kind === 'pet' && details.entity_type === 'record') {
    for (const [key, label] of [['breed', 'Breed'], ['color', 'Color'], ['birthday', 'Birthday']] as const) {
      const value = details[key];
      if (value) facts.push([label, key === 'birthday' ? formatDate(value, { day: 'numeric', month: 'long', year: 'numeric' }) : value]);
    }
    for (const [key, label] of petChecks) {
      if (details[key] !== undefined) facts.push([label, details[key] === 'true' ? 'Yes' : 'No']);
    }
    return facts;
  }
  const name = displayName(item);
  if (kind === 'anniversary' && name !== title) facts.push(['Occasion', title]);
  if (date)
    facts.push([
      kind === 'anniversary'
        ? 'Birthday'
        : kind === 'todo'
          ? 'Due date'
          : kind === 'medication'
            ? 'Start date'
            : 'Date',
      formatDate(
        date,
        kind === 'anniversary'
          ? { day: 'numeric', month: 'long' }
          : { day: 'numeric', month: 'long', year: 'numeric' }
      )
    ]);
  if (!['event', 'anniversary', 'medication', 'shopping', 'loan'].includes(kind))
    facts.push(['Priority', { low: 'Low', medium: 'Medium', high: 'High' }[priority]]);
  if (canComplete) facts.push(['Status', completed ? 'Completed' : 'Not completed']);
  for (const [key, value] of Object.entries(details)) {
    if (value == null || value === '' || internal.has(key) || (kind === 'todo' && key === 'list') || (key === 'person' && value === name))
      continue;
    if (key === 'reminder_days' && (!details.expiry_date || Number(value) === 0)) continue;
    const label =
      factLabels[key] || key.replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase());
    facts.push([
      label,
      key === 'duration'
        ? durationLabel(Number(value))
        : petChecks.some(([k]) => k === key) ? (value === 'true' ? 'Yes' : 'No') : String(value)
    ]);
  }
  if (notes) facts.push([kind === 'todo' ? 'Task details' : 'Notes', notes]);
  return facts;
}
