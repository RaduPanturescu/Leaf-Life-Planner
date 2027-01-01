import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey,
  day,
  birthdayDate,
  birthdayOrder,
  calendarEntries,
  taskSegment,
  completable,
  shift,
  todoGroups,
  cents,
  totals,
  payment,
  storageCost,
  storageRate,
  occurrenceCompleted,
  occurrenceGroup,
  GB
} from '../src/lib/domain';
import { blank, type Item, type Kind } from '../src/lib/model';
import { formatMinutes, parseTaskDuration, validTaskDuration } from '../src/lib/time';
import { command, draft } from '../src/lib/server/validation';
import { showcaseFacts } from '../src/lib/fields';
import { serializeTaskSlots, type TaskSlot } from '../src/lib/ongoing';
const item = (kind: Kind, date: string | null): Item => ({
  ...blank(kind, date),
  title: 'Example',
  id: crypto.randomUUID(),
  files: [],
  created_at: '',
  updated_at: ''
});
test('ongoing task occurrences project independently and participate in day clearing', () => {
  const task = item('todo', null);
  const slots: TaskSlot[] = [
    { id: crypto.randomUUID(), date: '2026-03-28', time: '23:30', duration: 60, completed: true },
    { id: crypto.randomUUID(), date: '2026-03-28', time: '09:00', duration: 60, completed: false },
    { id: crypto.randomUUID(), date: '2026-03-30', time: '10:00', duration: 60, completed: false }
  ];
  task.details.task_slots = serializeTaskSlots(slots);
  const firstDay = calendarEntries([task], '2026-03-28');
  assert.equal(firstDay.length, 2);
  assert.equal(firstDay.find((row) => row.slot?.id === slots[1].id)?.number, 1);
  assert.equal(firstDay.find((row) => row.slot?.id === slots[0].id)?.number, 2);
  assert.equal(firstDay[0].total, 3);
  assert.equal(occurrenceCompleted(firstDay.find((row) => row.slot?.id === slots[0].id)!), true);
  assert.equal(occurrenceCompleted(firstDay.find((row) => row.slot?.id === slots[1].id)!), false);
  const [continuation] = calendarEntries([task], '2026-03-29');
  assert.equal(continuation.continuation, true);
  assert.equal(continuation.number, 2);
  assert.equal(continuation.total, 3);
  assert.equal(calendarEntries([task], '2026-03-30')[0].number, 3);
  assert.equal(calendarEntries([task], '2026-03-31').length, 0);
  assert.deepEqual(completable([task], '2026-03-28'), [task]);
  assert.deepEqual(completable([task], '2026-03-29'), []);
  assert.deepEqual(completable([task], '2026-03-30'), [task]);
  task.completed = true;
  assert.deepEqual(completable([task], '2026-03-30'), []);
});
test('ongoing occurrence indicators update across dates when slots change', () => {
  const task = item('todo', null);
  const slots: TaskSlot[] = Array.from({ length: 5 }, (_, i) => ({
    id: crypto.randomUUID(), date: `2026-03-${String(25 + i).padStart(2, '0')}`,
    time: '09:00', duration: 60, completed: i === 1
  }));
  const update = (entries: TaskSlot[]) => { task.details.task_slots = serializeTaskSlots(entries); };
  update([slots[4], slots[1], slots[0], slots[3], slots[2]]);
  for (const [index, slot] of slots.entries()) {
    const [entry] = calendarEntries([task], slot.date);
    assert.equal(entry.number, index + 1);
    assert.equal(entry.total, 5);
  }
  update([{ ...slots[4], date: '2026-03-24' }, ...slots.slice(0, 4)]);
  assert.equal(calendarEntries([task], '2026-03-24')[0].number, 1);
  assert.equal(calendarEntries([task], slots[0].date)[0].number, 2);
  update([slots[4], slots[0]]);
  assert.deepEqual(calendarEntries([task], slots[4].date).map(({ number, total }) => [number, total]), [[2, 2]]);
  update([slots[4]]);
  const [single] = calendarEntries([task], slots[4].date);
  assert.equal(single.number, undefined);
  assert.equal(single.total, undefined);
  update([{ ...slots[4], time: '23:30' }]);
  const [singleContinuation] = calendarEntries([task], '2026-03-30');
  assert.equal(singleContinuation.continuation, true);
  assert.equal(singleContinuation.number, undefined);
  assert.equal(singleContinuation.total, undefined);
});
test('server validates ongoing task schedules and completion invariants', () => {
  const task = { ...blank('todo'), title: 'Ongoing' };
  const slot: TaskSlot = {
    id: crypto.randomUUID(), date: '2026-12-24', time: '10:00', duration: 60, completed: false
  };
  const encoded = serializeTaskSlots([slot]);
  const scheduled = { ...task, details: { task_slots: encoded } };
  assert.equal(draft.safeParse(scheduled).success, true);
  assert.equal(draft.safeParse({ ...scheduled, date: '2026-12-24' }).success, false);
  assert.equal(draft.safeParse({ ...scheduled, completed: true }).success, false);
  assert.equal(draft.safeParse({ ...scheduled, details: { task_slots: 'not json' } }).success, false);
  assert.equal(draft.safeParse({ ...scheduled, details: { task_slots: encoded, ongoing_completed_on: '2026-12-24' } }).success, false);
  assert.equal(draft.safeParse({ ...scheduled, kind: 'event' }).success, false);
  const done = serializeTaskSlots([{ ...slot, completed: true }]);
  assert.equal(draft.safeParse({
    ...task, completed: true,
    details: { task_slots: done, ongoing_completed_on: '2026-12-24', ongoing_completed_slot: slot.id }
  }).success, true);
  assert.equal(draft.safeParse({
    ...task, completed: true,
    details: { task_slots: done, ongoing_completed_on: '2026-12-24', ongoing_completed_slot: crypto.randomUUID() }
  }).success, false);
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
test('legacy task list metadata stays valid but is not shown as a task fact', () => {
  const task = item('todo', '2026-12-24');
  task.details.list = 'Personal';
  assert.equal(showcaseFacts(task, true).some(([label]) => label === 'List'), false);
  assert.equal(draft.safeParse({ ...blank('todo', task.date), title: task.title, details: task.details }).success, true);
  assert.equal(task.details.list, 'Personal');
  const shopping = item('shopping', null);
  shopping.details.list = 'Groceries';
  assert.deepEqual(showcaseFacts(shopping, true).find(([label]) => label === 'List'), ['List', 'Groceries']);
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
test('vehicle profile types accept legacy records and reject invalid or misplaced types', () => {
  const vehicle = { ...blank('vehicle'), title: 'Vehicle', details: { entity_type: 'record' } };
  for (const vehicle_type of [undefined, 'car', 'motorcycle']) {
    const details = vehicle_type ? { ...vehicle.details, vehicle_type } : vehicle.details;
    assert.equal(draft.safeParse({ ...vehicle, details }).success, true);
  }
  assert.equal(draft.safeParse({ ...vehicle, details: { ...vehicle.details, vehicle_type: 'plane' } }).success, false);
  assert.equal(draft.safeParse({ ...blank('vehicle'), title: 'Old entry', details: { vehicle_type: 'car' } }).success, false);
  assert.equal(draft.safeParse({ ...blank('pet'), title: 'Pet', details: { entity_type: 'record', vehicle_type: 'car' } }).success, false);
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
test('events remain visible despite legacy completion and are excluded from day and month clearing', () => {
  const date = '2026-03-10';
  const event = item('event', date);
  event.completed = true;
  const openEvent = item('event', '2026-03-11');
  const task = item('todo', date);
  const shopping = item('shopping', '2026-03-11');
  const admin = item('document', date);
  admin.details = { entity_type: 'activity' };
  const completedTask = item('todo', date);
  completedTask.completed = true;
  const rows = [event, openEvent, task, shopping, admin, completedTask];

  const occurrences = calendarEntries(rows, date);
  assert.equal(occurrenceCompleted(occurrences.find((entry) => entry.item === event)!), false);
  assert.equal(occurrenceCompleted(occurrences.find((entry) => entry.item === completedTask)!), true);
  assert.deepEqual(completable(rows, date), [task, admin]);
  assert.deepEqual(completable(rows, '2026-03-01', '2026-03-31'), [task, shopping, admin]);
  assert.equal(event.completed, true);
});
test('timed task segments handle minimum, maximum and exact-midnight durations', () => {
  const task = item('todo', '2026-03-10');
  task.details = { time: '10:30', duration: '15' };
  assert.deepEqual(taskSegment(task, task.date!), {
    start: 630, end: 645, continuesBefore: false, continuesAfter: false
  });
  assert.equal(taskSegment(task, '2026-03-11'), undefined);
  task.details = { time: '23:45', duration: '15' };
  assert.deepEqual(taskSegment(task, task.date!), {
    start: 1425, end: 1440, continuesBefore: false, continuesAfter: false
  });
  assert.equal(calendarEntries([task], '2026-03-11').length, 0);
  task.details = { time: '00:00', duration: '1440' };
  assert.deepEqual(taskSegment(task, task.date!), {
    start: 0, end: 1440, continuesBefore: false, continuesAfter: false
  });
  assert.equal(taskSegment(task, '2026-03-11'), undefined);
  task.details.time = '10:30';
  assert.deepEqual(taskSegment(task, task.date!), {
    start: 630, end: 1440, continuesBefore: false, continuesAfter: true
  });
  assert.deepEqual(taskSegment(task, '2026-03-11'), {
    start: 0, end: 630, continuesBefore: true, continuesAfter: false
  });
  assert.equal(taskSegment(task, '2026-03-12'), undefined);
  task.details = { time: '23:53', duration: '23' };
  assert.deepEqual(taskSegment(task, '2026-03-11'), {
    start: 0, end: 16, continuesBefore: true, continuesAfter: false
  });
});
test('duration inputs parse HH:MM with minute precision and enforce the supported range', () => {
  for (const [text, minutes] of [['00:15', 15], ['01:17', 77], ['23:59', 1439], ['24:00', 1440]] as const) {
    assert.equal(parseTaskDuration(text), minutes);
    assert.equal(formatMinutes(minutes), text);
    assert.equal(validTaskDuration(String(minutes)), true);
  }
  for (const value of ['', '00:00', '00:14', '01:60', '24:01', '25:00', '1:15', '0115'])
    assert.equal(parseTaskDuration(value), undefined);
});
test('task continuations preserve the original item and completion across civil boundaries', () => {
  const previousTZ = process.env.TZ;
  process.env.TZ = 'Europe/Bucharest';
  try {
    for (const [first, next] of [
      ['2024-02-29', '2024-03-01'],
      ['2026-12-31', '2027-01-01'],
      ['2026-03-28', '2026-03-29'],
      ['2026-03-29', '2026-03-30'],
      ['2026-10-24', '2026-10-25'],
      ['2026-10-25', '2026-10-26']
    ]) {
      for (const completed of [false, true]) {
        const task = item('todo', first);
        task.completed = completed;
        task.details = { time: '23:45', duration: '30' };
        const original = structuredClone(task);
        assert.deepEqual(taskSegment(task, first), {
          start: 1425, end: 1440, continuesBefore: false, continuesAfter: true
        });
        assert.deepEqual(taskSegment(task, next), {
          start: 0, end: 15, continuesBefore: true, continuesAfter: false
        });
        const [start] = calendarEntries([task], first);
        const continuations = calendarEntries([task], next);
        assert.equal(continuations.length, 1);
        const [continuation] = continuations;
        assert.equal(start.item, task);
        assert.equal(start.continuation, undefined);
        assert.equal(continuation.item, task);
        assert.equal(continuation.date, next);
        assert.equal(continuation.title, task.title);
        assert.equal(continuation.derived, false);
        assert.equal(continuation.continuation, true);
        assert.equal(occurrenceCompleted(continuation), completed);
        assert.deepEqual(task, original);
      }
    }
    for (const [first, next] of [
      ['2026-03-28', '2026-03-29'],
      ['2026-10-24', '2026-10-25']
    ]) {
      const task = item('todo', first);
      task.details = { time: '12:00', duration: '1440' };
      assert.deepEqual(taskSegment(task, next), {
        start: 0, end: 720, continuesBefore: true, continuesAfter: false
      });
    }
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});
test('clearing a day or month includes an open task continuing from the previous day', () => {
  const task = item('todo', '2026-03-31');
  task.details = { time: '23:45', duration: '30' };
  assert.deepEqual(completable([task], '2026-04-01'), [task]);
  assert.deepEqual(completable([task], '2026-04-01', '2026-04-30'), [task]);
  assert.deepEqual(completable([task], '2026-04-02'), []);
  task.details.duration = '15';
  assert.deepEqual(completable([task], '2026-04-01'), []);
  task.details.duration = '30';
  task.completed = true;
  assert.deepEqual(completable([task], '2026-04-01'), []);
});
test('task segments reject malformed, absent and unrelated data without hiding legacy tasks', () => {
  const task = item('todo', '2026-03-10');
  task.details = { time: '23:45', duration: '30' };
  assert.equal(taskSegment(task, '2026-03-09'), undefined);
  for (const date of ['2026-02-29', '2026-03-10x', '', 'not-a-date'])
    assert.equal(taskSegment(task, date), undefined);
  for (const date of [null, '2026-02-29', '2026-13-01']) {
    const invalid = { ...task, date };
    assert.equal(taskSegment(invalid, '2026-03-11'), undefined);
  }
  for (const time of [undefined, '', '24:00', '1:00', '12:60', ' 12:00']) {
    assert.equal(taskSegment({ ...task, details: { time, duration: '30' } }, task.date!), undefined);
  }
  for (const duration of [undefined, '', '0', '14', '1441', '1455', '-15', '15.0', '1e2', ' 30', 'Infinity']) {
    assert.equal(taskSegment({ ...task, details: { time: '23:45', duration } }, task.date!), undefined);
  }
  assert.equal(taskSegment({ ...task, kind: 'event' }, task.date!), undefined);
  const legacy = { ...task, details: { time: '23:45' } };
  assert.equal(taskSegment(legacy, task.date!), undefined);
  assert.equal(calendarEntries([legacy], task.date!).length, 1);
  assert.equal(calendarEntries([legacy], '2026-03-11').length, 0);
});
test('server validates task time and integer minute durations without changing event rules', () => {
  const valid = (date: string | null, details: Record<string, string>) =>
    draft.safeParse({ ...blank('todo', date), title: 'Task', details }).success;
  assert.equal(valid(null, {}), true);
  assert.equal(valid('2026-03-10', { time: '00:00' }), true);
  assert.equal(valid('2026-03-10', { time: '23:59', duration: '15', list: 'Work' }), true);
  assert.equal(valid('2026-03-10', { time: '09:00', duration: '1440' }), true);
  assert.equal(valid('2026-03-10', { time: '09:00', duration: '16' }), true);
  assert.equal(valid('2026-03-10', { time: '09:00', duration: '015' }), true);
  for (const duration of ['', '0', '14', '1441', '1455', '-15', '+15', '15.0', '1e2', ' 15', '15 '])
    assert.equal(valid('2026-03-10', { time: '09:00', duration }), false, duration);
  for (const time of ['', '24:00', '1:00', '12:60', ' 12:00'])
    assert.equal(valid('2026-03-10', { time }), false, time);
  assert.equal(valid('2026-03-10', { duration: '15' }), false);
  assert.equal(valid(null, { time: '09:00' }), false);
  assert.equal(valid(null, { time: '09:00', duration: '15' }), false);
  assert.equal(valid('2026-02-29', { time: '09:00' }), false);
  assert.equal(draft.safeParse({ ...blank('event'), title: 'Event', details: { time: '09:00' } }).success, true);
  assert.equal(draft.safeParse({ ...blank('event'), title: 'Event', details: { time: '09:00', duration: '15' } }).success, false);
  assert.equal(draft.safeParse({ ...blank('shopping'), title: 'Shopping', details: { time: '09:00' } }).success, false);
});
test('empty tomorrow, overdue, completed and undated tasks', () => {
  const rows = ['2026-03-01', '2026-03-03', '2026-02-01', null].map((d) => item('todo', d));
  const groups = todoGroups([...rows, { ...rows[0], completed: true }], '2026-03-01');
  assert.equal(groups[0].items.length, 1);
  assert.equal(groups[1].label, 'Tomorrow');
  assert.equal(groups[1].items.length, 0);
  assert.match(groups[3].label, /Overdue/);
  assert.equal(groups[4].label, 'Ongoing');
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
