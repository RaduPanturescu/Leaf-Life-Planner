import { blank, type Command, type Draft, type Item } from './model';

/** Named lists use an invisible shopping record so deleting the last row keeps its list. */
export const listName = (item: Item) => item.details.list?.trim() || 'Shopping list';
export function listMarker(list: string): Draft {
  return { ...blank('shopping'), title: 'Shopping list', details: { entity_type: 'list', list } };
}
export function shoppingItems(c: Extract<Command, { op: 'shopping' }>): Item[] {
  const time = new Date().toISOString();
  const drafts = [
    listMarker(c.list),
    ...[...new Set(c.rows.flatMap((row) => row.category ? [row.category] : []))].map((title) => ({
      ...blank('shopping'),
      title,
      details: { entity_type: 'category' as const, list: c.list }
    })),
    ...c.rows.map(({ title, quantity, category }) => ({
      ...blank('shopping'),
      title,
      details: { list: c.list, quantity, ...(category ? { category } : {}) }
    }))
  ];
  return drafts.map((draft) => ({
    ...draft,
    id: crypto.randomUUID(),
    files: [],
    created_at: time,
    updated_at: time
  }));
}
export function deleteRows(items: Item[], c: Extract<Command, { op: 'delete' }>) {
  const remaining = items.filter((i) => i.id !== c.id);
  const old = items.find((i) => i.id === c.id);
  if (
    old?.kind === 'shopping' &&
    c.emptyListId &&
    !remaining.some((i) => i.kind === 'shopping' && listName(i) === listName(old))
  )
    remaining.push({ ...old, ...listMarker(listName(old)), id: c.emptyListId, files: [] });
  return remaining;
}
