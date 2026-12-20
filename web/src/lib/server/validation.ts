import { z } from 'zod';
import { categories, labels, recordKinds, type Command, type Draft } from '../model';
import { loanFields, validLoan } from '../loans';
import { cents } from '../domain';
import { address } from './auth';
const text = (max: number) =>
  z.string().refine((s) => !s.includes('\0') && new TextEncoder().encode(s).length <= max);
const id = z.uuid();
const date = z.iso.date();
const fields: Record<string, string[]> = {
  event: ['time', 'location'],
  todo: ['list'],
  shopping: ['list', 'quantity'],
  anniversary: ['person', 'gift_ideas'],
  medication: ['dosage', 'doses_per_day'],
  loan: loanFields,
  vehicle: ['vehicle', 'mileage', 'record_type'],
  document: ['document_type', 'reference'],
  pet: ['pet_name', 'breed'],
  budget: ['amount', 'direction']
};
const profiles: Record<string, string[]> = {
  vehicle: ['vehicle', 'make', 'model', 'registration', 'year', 'mileage'],
  document: ['document_type', 'reference', 'issued_date', 'expiry_date', 'reminder_days'],
  pet: ['pet_name', 'birthday', 'species', 'breed']
};
const numberIn = (s: string, min: number, max: number, integer = false) =>
  s.trim() !== '' && Number(s) >= min && Number(s) <= max && (!integer || Number.isInteger(Number(s)));
/** Server allowlists fields per record type. Files, ownership and account roles never come from details. */
export function validDetails(i: Draft) {
  const { kind, details: d } = i;
  let allowed = fields[kind];
  if (d.entity_type !== undefined) {
    if (!recordKinds.includes(kind)) return false;
    if (d.entity_type === 'record') {
      if (i.date !== null || (d.expiry_date && !d.reminder_days)) return false;
      allowed = ['entity_type', ...profiles[kind]];
    } else if (
      d.entity_type === 'activity' &&
      id.safeParse(d.parent_id).success &&
      ['appointment', 'repair', 'maintenance', 'reminder', 'receipt', 'other'].includes(
        d.activity_type ?? ''
      )
    ) {
      allowed = ['entity_type', 'parent_id', 'activity_type'];
    } else return false;
  }
  if (kind === 'loan' && !validLoan(d)) return false;
  if (kind === 'anniversary' && !i.date) return false;
  if (kind === 'budget' && d.budget_type !== undefined) {
    if (i.notes || i.completed) return false;
    if (d.budget_type === 'card') {
      if (i.date || cents(d.debt) === null || !cents(d.limit)) return false;
      allowed = ['budget_type', 'debt', 'limit'];
    } else if (
      d.budget_type === 'transaction' &&
      i.date &&
      cents(d.amount) &&
      d.direction &&
      d.category &&
      Object.hasOwn(categories, d.category)
    ) {
      allowed = ['budget_type', 'amount', 'direction', 'category'];
    } else return false;
  }
  if (d.direction && !['income', 'expense'].includes(d.direction)) return false;
  if (d.record_type && !['maintenance', 'repair', 'vehicle'].includes(d.record_type)) return false;
  if (d.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) return false;
  for (const value of [d.issued_date, d.expiry_date, d.birthday])
    if (value && !date.safeParse(value).success) return false;
  if (d.reminder_days && (!/^\d+$/.test(d.reminder_days) || Number(d.reminder_days) > 3650))
    return false;
  if (
    (d.doses_per_day && !numberIn(d.doses_per_day, 1, 100, true)) ||
    (d.mileage && !numberIn(d.mileage, 0, 1e8, true)) ||
    (d.amount && !numberIn(d.amount, 0, 1e12))
  )
    return false;
  return Object.entries(d).every(
    ([k, v]) => allowed.includes(k) && text(k === 'gift_ideas' ? 5000 : 500).safeParse(v).success
  );
}
export const draft = z
  .strictObject({
    kind: z.enum(Object.keys(labels) as [Draft['kind'], ...Draft['kind'][]]),
    title: z.string().trim().min(1).pipe(text(200)),
    date: date.nullable(),
    priority: z.enum(['low', 'medium', 'high']),
    notes: text(20000),
    completed: z.boolean(),
    details: z.record(z.string(), text(5000))
  })
  .refine(validDetails);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const colors = z.strictObject({ event: color, todo: color, admin: color });
export const command: z.ZodType<Command> = z.discriminatedUnion('op', [
  z
    .strictObject({
      op: z.literal('save'),
      item: draft,
      id: id.optional(),
      createId: z.uuidv4().optional(),
      version: z.string().max(60).optional(),
      keep: z.array(id).max(20)
    })
    .refine((c) => !c.createId || (!c.id && !c.version)),
  z.strictObject({ op: z.literal('delete'), id }),
  z.strictObject({ op: z.literal('clear'), ids: z.array(id).min(1).max(10000), list: text(500) }),
  z.strictObject({ op: z.literal('colors'), colors }),
  z.strictObject({
    op: z.literal('profile'),
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^\x00-\x1F\x7F-\x9F]+$/)
  }),
  z.strictObject({ op: z.literal('registration'), open: z.boolean() }),
  z.strictObject({ op: z.literal('allow'), email: address }),
  z.strictObject({ op: z.literal('account'), id, action: z.enum(['remove', 'disable', 'enable']) }),
  z.strictObject({
    op: z.literal('cap'),
    gb: z.number().int().min(1).max(1000),
    previous: z.number().int(),
    rate: z.number(),
    confirmed: z.boolean()
  }),
  z.strictObject({ op: z.literal('cleanup') })
]);
