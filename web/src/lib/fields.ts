import type { Details, Draft } from './model';
/** Declarative detail fields keep older flat entries editable alongside newer profiles. */
export type Field = [keyof Details, string, ('text' | 'date' | 'number' | 'time')?, number?, number?];
export function fields(i: Draft): Field[] {
  const d = i.details;
  if (d.entity_type === 'activity') return [];
  switch (i.kind) {
    case 'event':
      return [
        ['time', 'Start time', 'time'],
        ['location', 'Location']
      ];
    case 'todo':
      return [['list', 'List name']];
    case 'shopping':
      return [
        ['list', 'List name'],
        ['quantity', 'Quantity']
      ];
    case 'anniversary':
      return [['gift_ideas', 'Gift ideas']];
    case 'medication':
      return [
        ['dosage', 'Dosage'],
        ['doses_per_day', 'Doses per day', 'number', 1, 100]
      ];
    case 'vehicle':
      return d.entity_type
        ? [
            ['make', 'Make'],
            ['model', 'Model'],
            ['registration', 'Registration'],
            ['year', 'Year'],
            ['mileage', 'Mileage (km)', 'number', 0, 1e8]
          ]
        : [
            ['vehicle', 'Vehicle'],
            ['mileage', 'Mileage (km)', 'number'],
            ['record_type', 'Record type']
          ];
    case 'pet':
      return d.entity_type
        ? [
            ['species', 'Species'],
            ['breed', 'Breed'],
            ['birthday', 'Birthday', 'date']
          ]
        : [
            ['pet_name', 'Pet name'],
            ['breed', 'Breed']
          ];
    case 'document':
      return [
        ['document_type', 'Document type'],
        ['reference', 'Reference'],
        ...(d.entity_type
          ? ([
              ['issued_date', 'Issue date', 'date'],
              ['expiry_date', 'Expiry date', 'date'],
              ['reminder_days', 'Reminder days before expiry (0 = none)', 'number', 0, 3650]
            ] as Field[])
          : [])
      ];
    case 'loan':
      return [
        ['principal', 'Principal (€)', 'number'],
        ['interest', 'Annual interest (%)', 'number', 0, 100],
        ['years', 'Term (years)', 'number', 0.01, 100]
      ];
    case 'budget':
      return d.budget_type === 'card'
        ? [
            ['debt', 'Outstanding debt (€)', 'number'],
            ['limit', 'Credit limit (€)', 'number', 0.01]
          ]
        : [['amount', 'Amount (€)', 'number', 0.01]];
  }
}
