import { cents } from './domain';
import { blank, type Draft, type Item } from './model';

export type CardAction = 'charge' | 'repay';
type LedgerItem = Pick<Item, 'kind' | 'details' | 'created_at'>;

export function cardBalance(card: Draft, action: CardAction, amount: string) {
  const debt = cents(card.details.debt);
  const limit = cents(card.details.limit);
  const value = cents(amount);
  if (card.kind !== 'budget' || card.details.budget_type !== 'card' || debt === null || !limit)
    throw new Error('Card unavailable or invalid. Reload and retry.');
  if (!value) throw new Error('Enter an amount greater than zero.');
  if (action === 'charge' && debt + value > limit)
    throw new Error('The charge exceeds the available credit.');
  if (action === 'repay' && value > debt) throw new Error('The repayment exceeds the outstanding debt.');
  return ((debt + (action === 'charge' ? value : -value)) / 100).toFixed(2);
}

export function openingCard(card: Draft) {
  const debt = cents(card.details.debt);
  const limit = cents(card.details.limit);
  if (debt === null || !limit || debt > limit)
    throw new Error('Outstanding debt cannot exceed the credit limit.');
}

/** A limit change is not recorded in the ledger, so only an unbroken version chain proves safety. */
export function repaymentLimitVerified(card: Item, entry: Item, later: LedgerItem[]) {
  return (
    later.length === 0 &&
    card.updated_at === entry.updated_at &&
    (entry.updated_at === entry.created_at ||
      entry.details.repayment_limit_verified === entry.created_at)
  );
}

/** Rewind later ledger operations in creation order, not their user-selected dates. */
export function editedRepaymentBalance(card: Item, entry: Item, later: LedgerItem[], amount: string) {
  const current = cents(card.details.debt);
  const limit = cents(card.details.limit);
  const previous = cents(entry.details.amount);
  const next = cents(amount);
  if (
    card.kind !== 'budget' ||
    card.details.budget_type !== 'card' ||
    entry.kind !== 'budget' ||
    entry.details.budget_type !== 'card_entry' ||
    entry.details.direction !== 'transfer' ||
    entry.details.card_id !== card.id ||
    current === null ||
    !limit ||
    !previous
  )
    throw new Error('Repayment or card unavailable. Reload and retry.');
  if (!next) throw new Error('Enter an amount greater than zero.');

  let debt = current;
  let minimum = current;
  let last = '';
  for (const item of [...later].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if (
      item.kind !== 'budget' ||
      item.details.budget_type !== 'card_entry' ||
      item.details.card_id !== card.id ||
      item.created_at <= entry.created_at ||
      item.created_at === last
    )
      throw new Error('Card history is ambiguous. Repayment cannot be edited.');
    const value = cents(item.details.amount);
    if (!value || (item.details.direction !== 'expense' && item.details.direction !== 'transfer'))
      throw new Error('Card history is invalid. Repayment cannot be edited.');
    debt += item.details.direction === 'expense' ? -value : value;
    if (debt < 0) throw new Error('Card history is invalid. Repayment cannot be edited.');
    minimum = Math.min(minimum, debt);
    last = item.created_at;
  }
  if (next - previous > minimum)
    throw new Error('The repayment exceeds the debt available at that time or after later actions.');
  if (next < previous && !repaymentLimitVerified(card, entry, later))
    throw new Error(
      'Cannot reduce this repayment because later card activity or limit changes cannot be verified.'
    );
  const revised = current + previous - next;
  if (revised > limit && revised > current)
    throw new Error('This change would exceed the credit limit.');
  return (revised / 100).toFixed(2);
}

export function cardEntry(
  card: Pick<Item, 'id' | 'title'>,
  action: CardAction,
  amount: string,
  date: string
): Draft {
  return {
    ...blank('budget', date),
    title: action === 'charge' ? 'Credit Charge' : 'Debt Repaid',
    details: {
      budget_type: 'card_entry',
      amount,
      direction: action === 'charge' ? 'expense' : 'transfer',
      category: action === 'charge' ? 'custom:Credit Charge' : 'other',
      card_id: card.id,
      card_name: card.title
    }
  };
}
