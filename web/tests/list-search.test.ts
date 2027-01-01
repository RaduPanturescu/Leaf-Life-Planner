import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, type Item } from '../src/lib/model';
import { matchesListSearch } from '../src/lib/list-search';

function item(kind: Item['kind']): Item {
  return {
    ...blank(kind), id: 'item', files: [], created_at: '', updated_at: '',
    title: 'Example', date: null, notes: '', details: {}
  };
}

test('search tolerates null and empty optional values across supported item kinds', () => {
  for (const kind of ['todo', 'anniversary', 'document', 'vehicle', 'medication', 'pet'] as const) {
    const entry = item(kind);
    entry.details = {
      person: null, gift_ideas: '', make: null, model: '', registration: null,
      breed: '', color: null, birthday: '', document_type: null, reference: '',
      issued_date: null, expiry_date: '', activity_type: null, doses_per_day: null
    } as unknown as Item['details'];
    assert.equal(matchesListSearch(entry, ''), true);
    assert.equal(matchesListSearch(entry, 'example'), true);
    assert.equal(matchesListSearch(entry, 'not-present'), false);
    assert.equal(matchesListSearch(entry, 'undefined'), false);
    assert.equal(matchesListSearch(entry, 'null'), false);
  }
});

test('search tolerates unexpected non-string projected values', () => {
  const entry = item('vehicle');
  entry.details = { entity_type: 'record', make: 123 } as unknown as Item['details'];
  assert.equal(matchesListSearch(entry, 'not-present'), false);
  assert.equal(matchesListSearch(entry, '123'), false);
});
