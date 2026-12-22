import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank } from '../src/lib/model';
import { shoppingItems, listName, deleteRows } from '../src/lib/shopping';
import { command, draft } from '../src/lib/server/validation';

test('shopping categories validate and legacy rows remain compatible', () => {
  const legacy = { op: 'shopping' as const, list: 'Groceries', rows: [{ title: 'Bread', quantity: '' }] };
  assert.ok(command.safeParse(legacy).success);
  const categorized = { ...legacy, rows: [{ title: 'Milk', quantity: '2', category: 'Dairy' }] };
  assert.ok(command.safeParse(categorized).success);
  assert.equal(shoppingItems(categorized)[1].details.entity_type, 'category');
  assert.equal(shoppingItems(categorized)[2].details.category, 'Dairy');
  assert.equal(shoppingItems(legacy)[1].details.category, undefined);
  assert.ok(!command.safeParse({ ...legacy, rows: [{ title: 'Milk', quantity: '', category: 'é'.repeat(101) }] }).success);
  assert.ok(!command.safeParse({ ...legacy, rows: [{ title: 'Milk', quantity: '', category: 'bad\0name' }] }).success);
  const marker = { ...blank('shopping'), title: 'Dairy', details: { entity_type: 'category', list: 'Groceries' } };
  assert.ok(draft.safeParse(marker).success);
  assert.ok(!draft.safeParse({ ...marker, details: { ...marker.details, quantity: '1' } }).success);
  assert.ok(!draft.safeParse({ ...blank('shopping'), title: 'Milk', details: { category: 'é'.repeat(101) } }).success);
  const old = shoppingItems(legacy)[1];
  old.details = {};
  assert.equal(listName(old), 'Shopping list');
  assert.equal(deleteRows([old], { op: 'delete', id: old.id, emptyListId: crypto.randomUUID() })[0].details.entity_type, 'list');
});
