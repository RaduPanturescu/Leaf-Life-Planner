import type { Item, categories } from './model';
type Category = keyof typeof categories;
type Expense = [string, Category, number, number];

/** Fixture data for local preview, never written to D1. */

export function sampleBudgetItems(): Item[] {
  const months: { net: number; extra: [string, Category, number] }[] = [
    { net: 200000, extra: ['Winter coat', 'shopping', 14500] },
    { net: 50000, extra: ['Laptop replacement', 'shopping', 65000] },
    { net: 250000, extra: ['Dental checkup', 'health', 13000] },
    { net: 100000, extra: ['Home supplies', 'shopping', 9500] },
    { net: 300000, extra: ['Concert tickets', 'leisure', 12500] },
    { net: 75000, extra: ['Bicycle repair', 'transport', 25000] },
    { net: 220000, extra: ['Holiday booking', 'leisure', 31000] },
    { net: 120000, extra: ['Summer clothes', 'shopping', 13500] },
    { net: 270000, extra: ['New headphones', 'shopping', 9900] },
    { net: 90000, extra: ['Car maintenance', 'transport', 26000] },
    { net: 180000, extra: ['Birthday gifts', 'shopping', 14500] },
    { net: 150000, extra: ['Holiday gifts', 'shopping', 23500] }
  ];
  return months.flatMap(({ net, extra }, index) => {
    const month = String(index + 1).padStart(2, '0');
    const expenses: Expense[] = [
      ['Rent', 'housing', 87500, 3],
      ['Groceries', 'food', 19500 + index * 125, 6],
      ['Electricity and internet', 'bills', 14800 + (index % 4) * 950, 9],
      ['Public transport', 'transport', 7800 + (index % 3) * 450, 12],
      ['Supermarket', 'food', 13200 + (index % 5) * 625, 15],
      ['Dining out', 'leisure', 8700 + (index % 4) * 700, 18],
      [...extra, 20]
    ];
    const totalExpenses = expenses.reduce((sum, entry) => sum + entry[2], 0);
    const entries: [string, 'income' | 'expense', number, number, Category][] = [
      ['Salary', 'income', 250000, 1, 'income'],
      ['Freelance project', 'income', totalExpenses + net - 250000, 19, 'income'],
      ...expenses.map(([title, category, amount, day]): (typeof entries)[number] => [
        title,
        'expense',
        amount,
        day,
        category
      ])
    ];
    return entries.map(([title, direction, amount, day, category], entryIndex): Item => ({
      id: `preview-budget-2026-${month}-${entryIndex}`,
      files: [],
      created_at: '',
      updated_at: '',
      kind: 'budget',
      title,
      date: `2026-${month}-${String(day).padStart(2, '0')}`,
      priority: 'medium',
      notes: '',
      completed: false,
      details: { budget_type: 'transaction', direction, amount: (amount / 100).toFixed(2), category }
    }));
  });
}
