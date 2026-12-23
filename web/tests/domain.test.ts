import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey,
  day,
  birthdayDate,
  birthdayOrder,
  calendarEntries,
  completable,
  shift,
  todoGroups,
  cents,
  totals,
  payment,
  storageCost,
  storageRate,
  occurrenceGroup,
  GB
} from '../src/lib/domain';
import { blank, type Item, type Kind } from '../src/lib/model';
import { command, draft } from '../src/lib/server/validation';
import { showcaseFacts } from '../src/lib/fields';
const item = (kind: Kind, date: string | null): Item => ({
  ...blank(kind, date),
  title: 'Example',
  id: crypto.randomUUID(),
  files: [],
  created_at: '',
  updated_at: ''
});
test('showcase priority labels are capitalized without changing stored values', () => {
  const task = item('todo', '2026-12-23');
  for (const [priority, label] of [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] as const) {
    task.priority = priority;
    assert.deepEqual(showcaseFacts(task, true).find(([name]) => name === 'Priority'), ['Priority', label]);
    assert.equal(task.priority, priority);
  }
  assert.equal(showcaseFacts(item('anniversary', '2000-12-23'), false).some(([name]) => name === 'Priority'), false);
});
test('vehicle profile details show only the four ordered vehicle facts', () => {
  const vehicle = item('vehicle', null);
  vehicle.details = {
    entity_type: 'record', vehicle: 'Car', mileage: '26000', year: '2025',
    registration: 'ABC123', model: '206', make: 'Peugeot'
  };
  vehicle.notes = 'Private note';
  assert.deepEqual(showcaseFacts(vehicle, false), [
    ['Brand', 'Peugeot'], ['Model', '206'], ['Year', '2025'], ['Mileage', '26000']
  ]);
  assert.equal(vehicle.details.registration, 'ABC123');
  vehicle.details.model = '';
  assert.deepEqual(showcaseFacts(vehicle, false).map(([label]) => label), ['Brand', 'Year', 'Mileage']);
  const activity = item('vehicle', '2026-01-01');
  activity.details = { entity_type: 'activity', activity_type: 'repair', parent_id: vehicle.id };
  assert.ok(showcaseFacts(activity, true).some(([label]) => label === 'Priority'));
  const legacy = item('vehicle', null);
  legacy.details = { vehicle: 'Legacy car' };
  assert.ok(showcaseFacts(legacy, true).some(([label]) => label === 'Vehicle'));
});
test('pet profiles show only pet facts and project annual birthdays into the calendar', () => {
  const pet = item('pet', null);
  pet.title = 'Blacky';
  pet.details = {
    entity_type: 'record', pet_name: 'Blacky', birthday: '2024-02-29', color: 'Black',
    breed: 'European', neutered: 'true', chipped: 'false'
  };
  assert.deepEqual(showcaseFacts(pet, false), [
    ['Breed', 'European'], ['Color', 'Black'], ['Birthday', '29 February 2024'],
    ['Neutered', 'Yes'], ['Chipped', 'No']
  ]);
  for (const date of ['2025-02-28', '2028-02-29', '2030-02-28']) {
    const [birthday] = calendarEntries([pet], date);
    assert.equal(birthday.item, pet);
    assert.equal(birthday.title, "Blacky's birthday");
    assert.equal(birthday.derived, true);
    assert.equal(birthday.birthday, true);
    assert.equal(occurrenceGroup(birthday), 'anniversary');
    assert.deepEqual(completable([pet], date), []);
  }
  assert.equal(calendarEntries([pet], '2028-02-28').length, 0);
  pet.details.birthday = '2024-02-30';
  assert.equal(calendarEntries([pet], '2025-02-28').length, 0);
  delete pet.details.birthday;
  assert.equal(calendarEntries([pet], '2025-02-28').length, 0);
  const activity = item('pet', '2026-01-01');
  activity.details = { entity_type: 'activity', activity_type: 'appointment', parent_id: pet.id };
  assert.ok(showcaseFacts(activity, true).some(([label]) => label === 'Priority'));
});
test('local dates, leap birthdays and expiry reminders', () => {
  assert.equal(dayKey(day('2024-02-29')), '2024-02-29');
  assert.equal(shift('2027-01-01', -1), '2026-12-31');
  const b = item('anniversary', '2020-02-29');
  assert.equal(calendarEntries([b], '2019-02-28').length, 1);
  assert.equal(calendarEntries([b], '2023-02-28').length, 1);
  assert.equal(calendarEntries([b], '2024-02-28').length, 0);
  const d = item('document', null);
  d.details.expiry_date = '2026-01-01';
  assert.equal(calendarEntries([d], '2025-12-02')[0].derived, true);
  assert.equal(calendarEntries([d], '2026-01-01').length, 1);
  d.details.reminder_days = '0';
  assert.equal(calendarEntries([d], '2025-12-02').length, 0);
});
test('birthdays use only month and day while preserving unchanged legacy years', () => {
  assert.equal(birthdayDate('02', '29'), '2000-02-29');
  assert.equal(birthdayDate('02', '30'), null);
  assert.equal(birthdayDate('04', '31'), null);
  assert.equal(birthdayDate('12', '31', '1984-12-31'), '1984-12-31');
  assert.equal(birthdayDate('02', '29', '1983-12-31'), '2000-02-29');
  const birthday = item('anniversary', '1984-12-31');
  assert.deepEqual(showcaseFacts(birthday, false).find(([name]) => name === 'Birthday'), [
    'Birthday', '31 December'
  ]);
  assert.equal(calendarEntries([birthday], '1900-12-31').length, 1);
});
test('birthdays sort from January to December and mark the next observed date', () => {
  const jan = item('anniversary', '1990-01-01');
  const feb = item('anniversary', '2000-02-29');
  const same = item('anniversary', '1975-02-28');
  const dec = item('anniversary', '1980-12-31');
  const missing = item('anniversary', null);
  const input = [dec, feb, missing, jan, same];
  const middle = birthdayOrder(input, '2026-02-28');
  assert.deepEqual(middle.items, [jan, same, feb, dec, missing]);
  assert.equal(middle.markerIndex, 1);
  assert.equal(middle.next, same);
  assert.equal(middle.previous, jan);
  assert.equal(middle.nextDate, '2026-02-28');
  assert.equal(birthdayOrder([feb, dec], '2026-02-28').nextDate, '2026-02-28');
  assert.equal(birthdayOrder([feb, dec], '2024-02-28').nextDate, '2024-02-29');
  const wrap = birthdayOrder([jan, feb, missing], '2026-12-31');
  assert.equal(wrap.markerIndex, 2);
  assert.equal(wrap.next, jan);
  assert.equal(wrap.previous, feb);
  assert.equal(wrap.nextDate, '2027-01-01');
  assert.equal(wrap.wraps, true);
  assert.equal(birthdayOrder([missing], '2026-01-01').markerIndex, -1);
  assert.deepEqual(input, [dec, feb, missing, jan, same]);
});
test('daily medication and card reminders stay outside bulk completion', () => {
  const med = item('medication', '2024-02-28');
  med.details = { recurrence: 'daily', end_date: '2024-03-01' };
  const card = item('budget', null);
  card.details = { budget_type: 'card', expiry_month: '2024-02' };
  const budget = item('budget', '2024-02-29');
  const rows = [med, card, budget];
  assert.equal(calendarEntries(rows, '2024-02-27').length, 0);
  assert.equal(calendarEntries(rows, '2024-02-28').length, 1);
  assert.deepEqual(
    calendarEntries(rows, '2024-02-29').map((r) => r.item.id),
    [med.id, card.id]
  );
  assert.equal(calendarEntries(rows, '2024-03-01').length, 1);
  assert.equal(calendarEntries(rows, '2024-03-02').length, 0);
  const todo = item('todo', '2024-02-29');
  assert.deepEqual(
    completable([...rows, todo, item('anniversary', med.date)], med.date!, '2024-03-01'),
    [todo]
  );
  assert.equal(
    draft.safeParse({ ...blank('medication', med.date), title: 'Vitamin', details: med.details })
      .success,
    true
  );
  assert.equal(
    draft.safeParse({
      ...blank('medication', med.date),
      title: 'Vitamin',
      details: { ...med.details, end_date: '2024-02-01' }
    }).success,
    false
  );
});
test('empty tomorrow, overdue, completed and undated tasks', () => {
  const rows = ['2026-03-01', '2026-03-03', '2026-02-01', null].map((d) => item('todo', d));
  const groups = todoGroups([...rows, { ...rows[0], completed: true }], '2026-03-01');
  assert.equal(groups[0].items.length, 1);
  assert.equal(groups[1].label, 'Tomorrow');
  assert.equal(groups[1].items.length, 0);
  assert.match(groups[3].label, /Overdue/);
  assert.equal(groups[4].label, 'No date');
});
test('exact cents, legacy amounts, card exclusion and mortgage estimates', () => {
  assert.equal(cents('1.01'), 101);
  assert.equal(cents('1.000'), null);
  assert.equal(cents('1e3'), null);
  const b = item('budget', '2026-08-28');
  b.details.amount = '12.45';
  const old = { ...b, details: { amount: '2.000', direction: 'income' as const } };
  assert.deepEqual(totals([b, old, { ...b, date: '2026-09-01' }], '2026-08'), {
    income: 200,
    expense: 1245,
    net: -1045,
    breakdown: { other: 1245 }
  });
  assert.equal(payment({ principal: '1200', interest: '0', years: '1' }), 100);
  assert.equal(payment({ principal: '200000', interest: '5', years: '30' })!.toFixed(2), '1073.64');
});
test('server rejects forged owner, injected fields, bad amounts and invalid records', () => {
  const b = item('budget', '2026-02-29');
  assert(!draft.safeParse({ ...blank('event'), title: 'test', owner: b.id }).success);
  assert(!draft.safeParse({ ...blank('todo'), title: 'test', details: { parent_id: b.id } }).success);
  assert(
    !draft.safeParse({
      ...blank('budget', b.date),
      title: 'test',
      details: { budget_type: 'card', limit: '12', debt: '5', cvv: '000' }
    }).success
  );
  assert(!command.safeParse({ op: 'account', id: b.id, action: 'promote' }).success);
  assert(!command.safeParse({ op: 'allow', email: '*@example.org' }).success);
  assert(!draft.safeParse({ ...blank('document', b.date), title: 'test' }).success);
});
test('full month storage scenarios use whole GB-months and effective rates', () => {
  assert.equal(storageCost(10 * GB, 0.015), '$0.00');
  assert.equal(storageCost(10 * GB + 1, 0.015), '$0.02');
  assert.equal(storageCost(50 * GB, 0.0185), '$0.74');
  assert.equal(storageRate(true, new Date('2027-03-14')), 0.015);
  assert.equal(storageRate(false, new Date('2027-01-01')), 0.0185);
  assert.equal(storageRate(true, new Date('2027-03-15')), 0.0185);
});
