import { blank, type Draft, type Details } from './model';
import { day, dayKey } from './domain';
import { financed, costFields } from './loans';

export const propertyCosts = costFields.filter((key) => key !== 'extra_payment');
export const editorTerms = [
  'property_price',
  'down_payment',
  'interest',
  'years',
  'term_months',
  'first_payment_date',
  'payment_day'
] as const;
type Field =
  (typeof editorTerms)[number] | (typeof costFields)[number] | 'payments_made' | 'principal' | 'title';
interface Input {
  label: string;
  type?: 'date' | 'text';
  min?: number;
  max?: number;
  step?: number;
  required?: boolean;
}
export const inputs: Record<Field, Input> = {
  title: { label: 'Loan name', type: 'text', required: true },
  principal: { label: 'Loan principal (€)', required: true, min: 0.01 },
  property_price: { label: 'Purchase price (€)', required: true, min: 0.01 },
  down_payment: { label: 'Down payment (€)' },
  interest: { label: 'Annual interest rate (%)', required: true, max: 100, step: 0.001 },
  years: { label: 'Term (years)', required: true, min: 1, max: 100, step: 1 },
  term_months: { label: 'Additional term (months)', max: 11, step: 1 },
  first_payment_date: { label: 'First payment date', type: 'date', required: true },
  payment_day: { label: 'Payment day each month', required: true, min: 1, max: 31, step: 1 },
  property_tax_annual: { label: 'Annual property tax (€)' },
  home_insurance_annual: { label: 'Annual home insurance (€)' },
  pmi_monthly: { label: 'Monthly mortgage insurance / PMI (€)' },
  hoa_monthly: { label: 'Monthly HOA fees (€)' },
  maintenance_monthly: { label: 'Monthly maintenance reserve (€)' },
  closing_costs: { label: 'Closing costs (€)' },
  monthly_rent: { label: 'Expected monthly rent (€)' },
  payments_made: { label: 'Payments already made', max: 1211, step: 1 },
  extra_payment: { label: 'Monthly extra principal (€)' }
};
export type WizardDraft = Partial<Record<Field, string>> & { loan_type?: Details['loan_type'] };
export interface LoanStep {
  title: string;
  fields: Field[];
  type?: 'mortgage' | 'personal';
  optional?: boolean;
}
const steps: LoanStep[] = [
  { title: 'What are you financing?', fields: [] },
  { title: 'Name your loan', fields: ['title'] },
  { title: 'Loan amount', fields: ['principal'], type: 'personal' },
  { title: 'Property purchase', fields: ['property_price'], type: 'mortgage' },
  { title: 'Down payment', fields: ['down_payment'], type: 'mortgage' },
  { title: 'Interest rate', fields: ['interest'] },
  { title: 'Loan term', fields: ['years'] },
  { title: 'Additional term', fields: ['term_months'] },
  { title: 'First payment', fields: ['first_payment_date'] },
  { title: 'Monthly payment day', fields: ['payment_day'] },
  { title: 'Property costs', fields: propertyCosts, type: 'mortgage', optional: true },
  { title: 'Payments already made', fields: ['payments_made'], optional: true },
  { title: 'Extra principal', fields: ['extra_payment'], optional: true }
];
export const loanWizardStepsFor = (type: WizardDraft['loan_type']) =>
  steps.filter((s) => !s.type || s.type === type);

/** Validate optional blank values separately. Test the literal precision before converting to numbers. */
export function loanWizardValidate(step: LoanStep, draft: WizardDraft) {
  if (!step.fields.length && !['mortgage', 'personal'].includes(draft.loan_type || ''))
    return 'Choose a loan type.';
  for (const name of step.fields) {
    const value = draft[name]?.trim();
    const field = inputs[name];
    if (!value) {
      if (field.required) return 'Enter ' + field.label + '.';
      continue;
    }
    if (field.type === 'text') {
      if (value.includes('\0') || new TextEncoder().encode(value).length > 200)
        return 'Loan name must be at most 200 UTF-8 bytes and contain no null characters.';
      continue;
    }
    if (field.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || dayKey(day(value)) !== value)
        return 'Enter a valid first payment date.';
      continue;
    }
    const precision = field.step === 1 ? 0 : field.step === 0.001 ? 3 : 2;
    const numeric = /^[+-]?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(value);
    const fraction = numeric?.[2] || numeric?.[3] || '';
    const digits = (numeric?.[1] || '') + fraction;
    const significant = digits.replace(/0+$/, '');
    const trailing = digits.length - significant.length;
    const rounded = !significant || fraction.length - Number(numeric?.[4] || 0) - trailing <= precision;
    if (
      !numeric ||
      value.length > 500 ||
      !rounded ||
      Number(value) < (field.min ?? 0) ||
      Number(value) > (field.max ?? 1e12)
    )
      return 'Enter a valid ' + field.label.toLowerCase() + '.';
  }
  if (
    step.fields.includes('down_payment') &&
    Number(draft.down_payment || 0) >= Number(draft.property_price)
  )
    return 'The down payment must be less than the purchase price.';
  return '';
}

/** Whitelist fields for the selected type so going back and changing type cannot leak costs. */
export function loanWizardPayload(draft: WizardDraft): Draft {
  const mortgage = draft.loan_type === 'mortgage';
  const number = (field: Field, fallback = '') =>
    draft[field] ? String(Number(draft[field])) : fallback;
  const details: Details = {
    loan_type: draft.loan_type,
    property_price: number(mortgage ? 'property_price' : 'principal'),
    down_payment: mortgage ? number('down_payment', '0') : '0',
    interest: number('interest'),
    years: number('years'),
    term_months: number('term_months'),
    first_payment_date: draft.first_payment_date,
    payment_day: number('payment_day'),
    payments_made: number('payments_made', '0'),
    extra_payment: number('extra_payment')
  };
  for (const key of propertyCosts) details[key] = mortgage ? number(key) : '';
  details.principal = String(financed(details));
  return { ...blank('loan'), title: draft.title!.trim(), details };
}
