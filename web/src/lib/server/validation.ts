import { z } from 'zod';
import { defaultColors, labels, recordKinds, type Command, type Draft } from '../model';
import { loanFields, validLoan } from '../loans';
import { validBudget } from '../budget';
import { address } from './auth';
import { validTaskDuration } from '../time';
import { TASK_SLOTS_MAX_BYTES, parseTaskSlots, validateTaskSlots } from '../ongoing';
const text = (max: number) =>
  z.string().refine((s) => !s.includes('\0') && new TextEncoder().encode(s).length <= max);
const id = z.uuid();
const date = z.iso.date();
const fields: Record<string, string[]> = {
  event: ['time', 'location'],
  todo: ['list', 'time', 'duration', 'task_slots', 'ongoing_completed_on', 'ongoing_completed_slot'],
  shopping: ['list', 'quantity', 'category'],
  anniversary: ['person', 'gift_ideas'],
  medication: ['dosage', 'doses_per_day', 'recurrence', 'end_date'],
  loan: loanFields,
  vehicle: ['vehicle', 'mileage', 'record_type'],
  document: ['document_type', 'reference'],
  pet: ['pet_name', 'breed'],
  budget: ['amount', 'direction']
};
const profiles: Record<string, string[]> = {
  vehicle: ['vehicle', 'vehicle_type', 'make', 'model', 'registration', 'year', 'mileage'],
  document: ['document_type', 'reference', 'issued_date', 'expiry_date', 'reminder_days'],
  pet: ['pet_name', 'birthday', 'species', 'breed', 'color', 'neutered', 'chipped']
};
const numberIn = (s: string, min: number, max: number, integer = false) =>
  s.trim() !== '' && Number(s) >= min && Number(s) <= max && (!integer || Number.isInteger(Number(s)));
/** Server allowlists fields per record type. Files, ownership and account roles never come from details. */
export function validDetails(i: Draft) {
  const { kind, details: d } = i;
  let allowed = fields[kind];
  if (kind === 'shopping' && d.entity_type === 'list') {
    return (
      !i.date &&
      !i.completed &&
      !i.notes &&
      !!d.list?.trim() &&
      text(500).safeParse(d.list).success &&
      Object.keys(d).length === 2
    );
  }
  if (kind === 'shopping' && d.entity_type === 'category') {
    return (
      !i.date &&
      !i.completed &&
      !i.notes &&
      !!d.list?.trim() &&
      text(500).safeParse(d.list).success &&
      Object.keys(d).length === 2
    );
  }
  if (kind === 'shopping' && d.category !== undefined &&
      (!d.category.trim() || d.category !== d.category.trim() || !text(200).safeParse(d.category).success))
    return false;
  if (kind === 'medication' && (d.recurrence !== undefined || d.end_date !== undefined)) {
    if (!i.date || i.date.startsWith('0000') || (d.recurrence !== undefined && d.recurrence !== 'daily'))
      return false;
    if (d.end_date && (!date.safeParse(d.end_date).success || d.end_date < i.date)) return false;
  }
  if ([d.neutered, d.chipped].some((v) => v !== undefined && v !== 'true' && v !== 'false'))
    return false;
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
  if (kind === 'budget' && d.budget_type !== undefined) return validBudget(i);
  if (kind === 'todo' && (d.time !== undefined || d.duration !== undefined)) {
    if (!i.date || !date.safeParse(i.date).success || !d.time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))
      return false;
    if (d.duration !== undefined && !validTaskDuration(d.duration)) return false;
  }
  if (kind === 'todo' && (d.task_slots !== undefined || d.ongoing_completed_on !== undefined || d.ongoing_completed_slot !== undefined)) {
    if (i.date || d.time || d.duration || (d.task_slots !== undefined && !validateTaskSlots(d.task_slots)))
      return false;
    const slots = parseTaskSlots(d.task_slots);
    if (slots.length && i.completed !== slots.every((slot) => slot.completed)) return false;
    if (d.ongoing_completed_on !== undefined &&
        (!i.completed || !date.safeParse(d.ongoing_completed_on).success)) return false;
    if (d.ongoing_completed_slot !== undefined &&
        (!i.completed || !slots.some((slot) => slot.id === d.ongoing_completed_slot && slot.completed)))
      return false;
  }
  if (d.direction && !['income', 'expense'].includes(d.direction)) return false;
  if (d.vehicle_type !== undefined && !['car', 'motorcycle'].includes(d.vehicle_type)) return false;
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
    ([k, v]) => allowed.includes(k) && text(k === 'task_slots' ? TASK_SLOTS_MAX_BYTES : k === 'gift_ideas' ? 5000 : 500).safeParse(v).success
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
    details: z.record(z.string(), text(TASK_SLOTS_MAX_BYTES))
  })
  .refine(validDetails);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const colors = z.strictObject({
  event: color,
  todo: color,
  admin: color,
  anniversary: color.default(defaultColors.anniversary)
});
export const command: z.ZodType<Command> = z.discriminatedUnion('op', [
  z
    .strictObject({
      op: z.literal('save'),
      item: draft,
      id: id.optional(),
      createId: z.uuidv4().optional(),
      version: z.string().max(60).optional(),
      installment: z.number().int().positive().optional(),
      paymentDate: date.optional(),
      requireAdjusterDisabled: z.literal(true).optional(),
      keep: z.array(id).max(20)
    })
    .refine(
      (c) =>
        (!c.createId || (!c.id && !c.version)) &&
        (!c.requireAdjusterDisabled || (c.item.kind === 'todo' && c.item.date === null && !!c.id && !!c.version)) &&
        (c.installment
          ? c.item.kind === 'loan' && !!c.id && !!c.version && !!c.paymentDate
          : !c.paymentDate)
    ),
  z.strictObject({
    op: z.literal('delete'),
    id,
    emptyListId: z.uuidv4().optional(),
    version: z.string().max(60).optional()
  }),
  z.strictObject({
    op: z.literal('card_create'),
    createId: z.uuidv4(),
    item: draft.refine((i) => i.kind === 'budget' && i.details.budget_type === 'card'),
    date
  }),
  z.strictObject({
    op: z.literal('card_action'),
    id,
    version: z.string().min(1).max(60),
    action: z.enum(['charge', 'repay']),
    amount: text(32),
    date
  }),
  z.strictObject({
    op: z.literal('card_repayment_edit'),
    id,
    version: z.string().min(1).max(60),
    amount: text(32),
    date
  }),
  z.strictObject({
    op: z.literal('task_adjust'),
    items: z.array(z.strictObject({
      id,
      version: z.string().min(1).max(60),
      item: draft.refine((item) => item.kind === 'todo' && item.date === null)
    })).min(1).max(1000),
    schedule: z.array(z.strictObject({ id, version: z.string().min(1).max(60) })).max(10000)
  }).refine((value) =>
    new Set(value.items.map((item) => item.id)).size === value.items.length &&
    new Set(value.schedule.map((item) => item.id)).size === value.schedule.length),
  z.strictObject({
    op: z.literal('shopping'),
    list: z.string().trim().min(1).pipe(text(500)),
    rows: z
      .array(
        z.strictObject({
          title: z.string().trim().min(1).pipe(text(200)),
          quantity: z.string().trim().pipe(text(500)),
          category: z.string().trim().pipe(text(200)).optional()
        })
      )
      .max(1000)
  }),
  z.strictObject({ op: z.literal('clear'), ids: z.array(id).min(1).max(10000), list: text(500) }),
  z.strictObject({ op: z.literal('colors'), colors }),
  z.strictObject({ op: z.literal('profile_picture'), action: z.enum(['upload', 'remove']) }),
  z.strictObject({
    op: z.literal('profile'),
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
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
