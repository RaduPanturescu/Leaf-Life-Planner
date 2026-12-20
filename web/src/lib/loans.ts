import { day, dayKey, monthAt, payment } from './domain';
import type { Details, Draft } from './model';

export const loanTypes = { mortgage: 'Mortgage', auto: 'Auto loan', personal: 'Personal loan' };
export const costs = {
  property_tax_annual: 'Annual property tax',
  home_insurance_annual: 'Annual home insurance',
  pmi_monthly: 'Monthly mortgage insurance (PMI)',
  hoa_monthly: 'Monthly HOA fees',
  maintenance_monthly: 'Monthly maintenance reserve',
  closing_costs: 'Closing costs',
  extra_payment: 'Monthly extra principal',
  monthly_rent: 'Expected monthly rent'
} as const satisfies Partial<Record<keyof Details, string>>;
export const costFields = Object.keys(costs) as (keyof typeof costs)[];
export const loanFields = [
  'principal',
  'interest',
  'years',
  'loan_type',
  'property_price',
  'down_payment',
  'term_months',
  'first_payment_date',
  'payment_day',
  'payments_made',
  ...costFields
] satisfies (keyof Details)[];

function inRange(text: string | undefined, min = 0, max = 1e12, integer = false) {
  if (!text || !/^\d+(?:\.\d+)?$/.test(text)) return false;
  const value = Number(text);
  return value >= min && value <= max && (!integer || Number.isInteger(value));
}

/** Older drafts have a principal and possibly fractional years, with no schedule inputs. */
export function validLoan(d: Details) {
  if (d.loan_type !== undefined && !Object.hasOwn(loanTypes, d.loan_type)) return false;
  if (
    d.first_payment_date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(d.first_payment_date) ||
      dayKey(day(d.first_payment_date)) !== d.first_payment_date)
  )
    return false;
  if (d.interest && !inRange(d.interest, 0, 100)) return false;
  if (d.years && !inRange(d.years, 0.01, 100, !!d.term_months)) return false;
  if (d.term_months && !inRange(d.term_months, 0, 11, true)) return false;
  if (d.payment_day && !inRange(d.payment_day, 1, 31, true)) return false;
  if (d.payments_made && !inRange(d.payments_made, 0, 1200, true)) return false;
  for (const field of ['principal', 'property_price', 'down_payment', ...costFields] as const) {
    if (d[field] && !inRange(d[field])) return false;
  }
  if (d.property_price !== undefined) {
    const principal = financed(d);
    return (
      principal > 0 &&
      !!d.interest &&
      !!d.years &&
      !!d.first_payment_date &&
      (!d.principal || Math.abs(Number(d.principal) - principal) < 0.005)
    );
  }
  return !d.down_payment && !d.loan_type;
}

export function financed(d: Details) {
  return (
    (Math.round(Number(d.property_price || d.principal) * 100) -
      Math.round(Number(d.down_payment || 0) * 100)) /
    100
  );
}

/** Expand a legacy entry for display or editing without mutating its saved fields. */
export function loanDefaults(item: Draft, today: string): Details {
  const d = item.details;
  const first = d.first_payment_date || item.date || monthAt(today, 1);
  const months = Math.round(Number(d.years || 30) * 12) + Number(d.term_months || 0);
  return {
    ...d,
    loan_type: d.loan_type || 'mortgage',
    property_price: d.property_price || d.principal,
    down_payment: d.down_payment || '0',
    years: months < 12 ? d.years : String(Math.floor(months / 12)),
    term_months: months < 12 ? '' : String(months % 12),
    first_payment_date: first,
    payment_day: d.payment_day || String(day(first).getDate())
  };
}

/** All monetary values in the schedule and analysis are euros. Round each instalment in cents. */
export interface Instalment {
  number: number;
  dateKey: string;
  payment: number;
  principal: number;
  interest: number;
  balance: number;
}

/** Keep the first date literal, then clamp the requested day independently in each month. */
function dueDate(first: Date, dayOfMonth: number, offset: number) {
  if (!offset) return dayKey(first);
  const date = new Date(first);
  date.setMonth(first.getMonth() + offset + 1, 0);
  date.setDate(Math.min(dayOfMonth, date.getDate()));
  return dayKey(date);
}

/** Live editor totals, without building the entire repayment schedule on each keystroke. */
export function loanEstimate(d: Details) {
  if (!validLoan(d) || !d.first_payment_date || !d.interest || !d.years) return null;
  const principal = financed(d);
  const propertyPrice = Number(d.property_price || d.principal);
  const base = payment({ ...d, principal: String(principal) });
  if (!base || !Number.isFinite(base)) return null;
  const baseCents = Math.round(base * 100);
  const monthlyCents = baseCents + Math.round(Number(d.extra_payment || 0) * 100);
  const propertyTaxMonthly = Number(d.property_tax_annual || 0) / 12;
  const insuranceMonthly = Number(d.home_insurance_annual || 0) / 12;
  const pmiMonthly = Number(d.pmi_monthly || 0);
  const hoaMonthly = Number(d.hoa_monthly || 0);
  const maintenanceMonthly = Number(d.maintenance_monthly || 0);
  const recurringCosts =
    propertyTaxMonthly + insuranceMonthly + pmiMonthly + hoaMonthly + maintenanceMonthly;
  const monthlyPayment = monthlyCents / 100;
  const monthlyAllIn = monthlyPayment + recurringCosts;
  return {
    principal,
    propertyPrice,
    monthlyCents,
    basePayment: baseCents / 100,
    monthlyPayment,
    monthlyAllIn,
    recurringCosts,
    propertyTaxMonthly,
    insuranceMonthly,
    pmiMonthly,
    hoaMonthly,
    maintenanceMonthly
  };
}

/** Fixed-rate estimate. Recurring costs affect cash flow but never reduce the outstanding balance. */
export function loanCalculate(d: Details, asOf = new Date()) {
  const estimate = loanEstimate(d);
  if (!estimate || !d.first_payment_date || !d.years) return null;
  const { principal, propertyPrice, monthlyCents, monthlyAllIn, recurringCosts } = estimate;
  const first = day(d.first_payment_date);
  const paymentDay = Number(d.payment_day || first.getDate());
  const periods = Math.round(Number(d.years) * 12) + Number(d.term_months || 0);
  const rate = Number(d.interest) / 1200;
  let balance = Math.round(principal * 100);
  const schedule: Instalment[] = [];
  let totalInterestCents = 0,
    paidInterestCents = 0,
    paymentsMade = 0,
    paidCents = 0;
  const explicitPayments = !!d.payments_made;
  const cutoff = dayKey(asOf);
  for (let n = 1; n <= periods && balance > 0; n++) {
    const interest = Math.round(balance * rate);
    // Settle any rounding remainder with the final instalment.
    const paid = n === periods ? balance : Math.min(balance, monthlyCents - interest);
    if (paid <= 0) return null;
    balance -= paid;
    const dateKey = dueDate(first, paymentDay, n - 1);
    totalInterestCents += interest;
    if (explicitPayments ? n <= Number(d.payments_made) : dateKey <= cutoff) {
      paymentsMade = n;
      paidInterestCents += interest;
      paidCents += paid;
    }
    schedule.push({
      number: n,
      dateKey,
      payment: (paid + interest) / 100,
      principal: paid / 100,
      interest: interest / 100,
      balance: balance / 100
    });
  }
  const cashToClose = Number(d.down_payment || 0) + Number(d.closing_costs || 0);
  const monthlyRent = Number(d.monthly_rent || 0);
  const monthlyCashFlow = monthlyRent - monthlyAllIn;
  const annualCashFlow = monthlyCashFlow * 12;
  return {
    ...estimate,
    schedule,
    paymentsMade,
    explicitPayments,
    cashToClose,
    principalPaid: paidCents / 100,
    currentBalance: (Math.round(principal * 100) - paidCents) / 100,
    progressPercent: (paidCents / Math.round(principal * 100)) * 100,
    interestPaid: paidInterestCents / 100,
    totalInterest: totalInterestCents / 100,
    totalRepaid: principal + totalInterestCents / 100,
    monthlyRent,
    monthlyCashFlow,
    annualCashFlow,
    grossYield: (monthlyRent * 1200) / propertyPrice,
    capRate: ((monthlyRent - recurringCosts) * 1200) / propertyPrice,
    cashOnCash: cashToClose > 0 ? (annualCashFlow * 100) / cashToClose : null
  };
}
