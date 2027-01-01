/** Planner vocabulary shared by the client, the server and the importer. */
export const labels = {
  event: 'Events',
  todo: 'To-do lists',
  shopping: 'Shopping',
  anniversary: 'Anniversaries',
  document: 'Documents',
  vehicle: 'Vehicles',
  medication: 'Medication',
  pet: 'Pets',
  budget: 'Budget',
  loan: 'Loans & mortgage'
} as const;
export type Kind = keyof typeof labels;
export type View = Kind | 'calendar' | 'profile' | 'admin' | 'investments' | 'flights';
export const recordKinds: Kind[] = ['document', 'vehicle', 'pet'];
export const categories = {
  food: 'Food & dining',
  housing: 'Housing',
  transport: 'Transport',
  shopping: 'Shopping',
  health: 'Health',
  leisure: 'Leisure',
  bills: 'Bills',
  income: 'Income',
  other: 'Other'
};
export const defaultColors = {
  event: '#5281dd',
  todo: '#ca9453',
  admin: '#628e86',
  anniversary: '#b77ab7'
};
export type Colors = typeof defaultColors;
/** Public account projection. Identity tokens and provider subjects stay on the server. */
export interface Member {
  id: string;
  email: string;
  name: string;
  admin: boolean;
  colors: Colors;
  picture?: Attachment | null;
}
/** R2 metadata only. The server checks ownership on each download. */
export interface Attachment {
  id: string;
  mime: string;
  bytes: number;
}
/** All persisted details are strings for legacy compatibility. Monetary inputs are decimal euros. */
export interface Details {
  time?: string;
  /** Task duration in integer minutes. */
  duration?: string;
  /** Individually scheduled occurrences of an undated task, encoded as JSON. */
  task_slots?: string;
  ongoing_completed_on?: string;
  ongoing_completed_slot?: string;
  location?: string;
  list?: string;
  quantity?: string;
  person?: string;
  gift_ideas?: string;
  /** Absent on pre-profile legacy records. A record owns zero or more activities. */
  entity_type?: 'record' | 'activity' | 'list' | 'category';
  /** Only a same-owner, same-kind record UUID is valid here. */
  parent_id?: string;
  activity_type?: string;
  vehicle?: string;
  vehicle_type?: 'car' | 'motorcycle';
  make?: string;
  model?: string;
  registration?: string;
  year?: string;
  mileage?: string;
  record_type?: string;
  document_type?: string;
  reference?: string;
  issued_date?: string;
  expiry_date?: string;
  /** Calendar lead time in days, from 0 (disabled) to 3650. */
  reminder_days?: string;
  pet_name?: string;
  species?: string;
  breed?: string;
  birthday?: string;
  color?: string;
  /** String booleans keep D1 details compatible with the editor and importer. */
  neutered?: 'true' | 'false';
  chipped?: 'true' | 'false';
  /** Daily occurrences include both the start date and optional final day. */
  recurrence?: 'daily';
  end_date?: string;
  doses_per_day?: string;
  dosage?: string;
  budget_type?: 'transaction' | 'card' | 'net_worth' | 'card_entry';
  brand?: 'visa' | 'mastercard' | 'revolut' | 'bancontact';
  /** YYYY-MM, shown as a reminder on the final day of the month. */
  expiry_month?: string;
  amount?: string;
  direction?: 'expense' | 'income' | 'transfer';
  category?: string;
  card_id?: string;
  card_name?: string;
  repayment_limit_verified?: string;
  limit?: string;
  debt?: string;
  /** Original financed amount in euros. Older loans only have this, interest and years. */
  principal?: string;
  loan_type?: 'mortgage' | 'auto' | 'personal';
  property_price?: string;
  down_payment?: string;
  /** Extra months beyond the whole years in the term. */
  term_months?: string;
  first_payment_date?: string;
  /** Day 1–31. Short months use the last valid day. */
  payment_day?: string;
  property_tax_annual?: string;
  home_insurance_annual?: string;
  pmi_monthly?: string;
  hoa_monthly?: string;
  maintenance_monthly?: string;
  closing_costs?: string;
  extra_payment?: string;
  monthly_rent?: string;
  /** Empty estimates progress by date. An explicit zero overrides that estimate. */
  payments_made?: string;
  /** Once a loan has recorded payments its original terms stay locked. */
  history_locked?: '1';
  interest?: string;
  years?: string;
}
/** Dates are local calendar days. Null on profiles, cards and unscheduled items. */
export interface Draft {
  kind: Kind;
  title: string;
  date: string | null;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
  notes: string;
  details: Details;
}
/** Only return the owner's entries. updated_at is also the optimistic edit version. */
export interface Item extends Draft {
  id: string;
  files: Attachment[];
  created_at: string;
  updated_at: string;
}
/** Admin projection. Enrolled means a verified Access subject has been linked. */
export interface Account {
  id: string;
  email: string;
  admin: boolean;
  allowed: boolean;
  active: boolean;
  enrolled: boolean;
  bytes: number;
  /** UTC Unix seconds; absent in demo/optimistic data, null before first recorded request. */
  lastActivity?: number | null;
}
/** Decimal bytes, UTC monthly operation counts, and the subscription's price in USD/GB-month. */
export interface Usage {
  used: number;
  reserved: number;
  cap: number;
  writes: number;
  reads: number;
  rate: number;
}
export interface AdminData {
  accounts: Account[];
  activityAvailable?: boolean;
  registration: boolean;
  usage: Usage;
}
/** Serialized page data. Never include a raw D1 row or environment object here. */
export interface Snapshot {
  user: Member;
  items: Item[];
  admin?: AdminData;
  spaceWarning?: string;
  demo: boolean;
  local: boolean;
}
/** Acknowledges an item save without reloading the full planner or echoing private bindings. */
export interface SaveReceipt {
  id: string;
  updated_at: string;
  added: Attachment[];
}
export interface ActionResult {
  message: string;
  saved?: SaveReceipt;
}
export interface EditorState {
  draft: Draft;
  item?: Item;
  occurrenceId?: string;
  occurrenceDate?: string;
  startEditing?: boolean;
  uploads?: File[];
  keep?: string[];
}

/** Mutation contract. New uploads use multipart alongside save or profile_picture. */
export type Command =
  | {
      op: 'save';
      item: Draft;
      id?: string;
      createId?: string;
      version?: string;
      installment?: number;
      paymentDate?: string;
      requireAdjusterDisabled?: boolean;
      keep: string[];
    }
  | { op: 'delete'; id: string; version?: string; emptyListId?: string }
  | { op: 'card_create'; createId: string; item: Draft; date: string }
  | {
      op: 'card_action';
      id: string;
      version: string;
      action: 'charge' | 'repay';
      amount: string;
      date: string;
    }
  | { op: 'card_repayment_edit'; id: string; version: string; amount: string; date: string }
  | { op: 'task_adjust'; items: { id: string; version: string; item: Draft }[];
      schedule: { id: string; version: string }[] }
  | { op: 'shopping'; list: string; rows: { title: string; quantity: string; category?: string }[] }
  | { op: 'clear'; ids: string[]; list: string }
  | { op: 'profile'; name: string }
  | { op: 'profile_picture'; action: 'upload' | 'remove' }
  | { op: 'colors'; colors: Colors }
  | { op: 'registration'; open: boolean }
  | { op: 'allow'; email: string }
  | { op: 'account'; id: string; action: 'remove' | 'disable' | 'enable' }
  | { op: 'cap'; gb: number; previous: number; rate: number; confirmed: boolean }
  | { op: 'cleanup' };
export function blank(kind: Kind, date: string | null = null): Draft {
  return {
    kind,
    date,
    priority: 'medium',
    title: '',
    notes: '',
    completed: false,
    details: recordKinds.includes(kind)
      ? { entity_type: 'record', ...(kind === 'document' ? { reminder_days: '30' } : {}) }
      : kind === 'budget'
        ? { budget_type: 'transaction', category: 'other', direction: 'expense' }
        : {}
  };
}
