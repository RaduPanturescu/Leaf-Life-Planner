import { cents } from './domain';
import { blank, type Draft, type Item } from './model';

export type CardAction = 'charge' | 'repay';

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
