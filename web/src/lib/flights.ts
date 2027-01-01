import { z } from 'zod';

const bytes = new TextEncoder();
const wellFormed = (value: string) =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value);
const text = (max: number, multiline = false) => z.string()
  .refine((value) => wellFormed(value) && bytes.encode(value).length <= max)
  .refine((value) => !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u :
    /[\u0000-\u001f\u007f-\u009f]/u).test(value));
const place = text(100).refine((value) => value.trim().length > 0);
const id = z.uuid();
const version = z.iso.datetime({ precision: 3 }).refine((value) => !value.startsWith('0000') && value < '9999');
const fields = {
  date: z.iso.date().refine((value) => !value.startsWith('0000')),
  origin: place,
  destination: place,
  airline: text(100).optional().default(''),
  flightNumber: text(40).optional().default(''),
  notes: text(4000, true).optional().default('')
};

export const flightInput = z.strictObject({
  ...fields,
  id: id.optional(),
  updatedAt: version.optional()
}).refine((value) => (value.id === undefined) === (value.updatedAt === undefined));

export const flightCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('save'), flight: flightInput }),
  z.strictObject({ action: z.literal('delete'), id, updatedAt: version })
]);

export type FlightCommand = z.infer<typeof flightCommand>;
export type Flight = z.output<typeof flightInput> & { id: string; updatedAt: string };
