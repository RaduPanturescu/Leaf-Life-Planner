import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TASK_SLOTS_MAX_BYTES,
  TASK_SLOTS_MAX_COUNT,
  parseTaskSlots,
  serializeTaskSlots,
  taskSlotNumber,
  taskSlotNumbers,
  taskSlotSegment,
  validateTaskSlots,
  type TaskSlot
} from '../src/lib/ongoing';

const slot = (overrides: Partial<TaskSlot> = {}): TaskSlot => ({
  id: '00000000-0000-4000-8000-000000000001',
  date: '2024-02-29',
  time: '23:30',
  duration: 60,
  completed: false,
  ...overrides
});

test('task slots parse and serialize strictly without silent fallback', () => {
  const slots = [slot(), slot({ id: '00000000-0000-4000-8000-000000000002', completed: true })];
  assert.deepEqual(parseTaskSlots(), []);
  assert.deepEqual(parseTaskSlots('[]'), []);
  assert.deepEqual(parseTaskSlots(serializeTaskSlots(slots)), slots);
  for (const value of ['', 'null', '{}', '[', '[null]', '[1]', '[] trailing', 'undefined']) {
    assert.equal(validateTaskSlots(value), false, value);
    assert.throws(() => parseTaskSlots(value), /invalid task slots/i);
  }
});

test('task slot validation enforces fields, types and UUID uniqueness', () => {
  const good = slot();
  const invalid: unknown[] = [
    { ...good, id: 'not-a-uuid' },
    { ...good, id: '00000000-0000-4000-7000-000000000001' },
    { ...good, id: '00000000-0000-9000-8000-000000000001' },
    { ...good, time: '24:00' }, { ...good, time: '12:60' }, { ...good, time: '9:00' },
    { ...good, time: 1230 }, { ...good, duration: 14 }, { ...good, duration: 1441 },
    { ...good, duration: 15.5 }, { ...good, duration: '60' }, { ...good, duration: null },
    { ...good, completed: 0 }, { ...good, completed: 'false' },
    { ...good, unexpected: true },
    Object.fromEntries(Object.entries(good).filter(([key]) => key !== 'completed'))
  ];
  for (const item of invalid) {
    assert.equal(validateTaskSlots(JSON.stringify([item])), false, JSON.stringify(item));
    assert.throws(() => serializeTaskSlots([item as TaskSlot]), /invalid task slots/i);
  }
  const upper = slot({ id: 'ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF' });
  assert.equal(validateTaskSlots(JSON.stringify([upper, { ...upper, id: upper.id.toLowerCase() }])), false);
  assert.throws(() => serializeTaskSlots([good, good]), /invalid task slots/i);
  assert.throws(() => serializeTaskSlots([{ ...good, extra: undefined } as TaskSlot]), /invalid task slots/i);
  assert.equal(validateTaskSlots(JSON.stringify([slot({ duration: 15 }), slot({
    id: '00000000-0000-4000-8000-000000000002', duration: 1440, time: '00:00'
  })])), true);
});

test('task slot dates are strict Gregorian civil dates', () => {
  for (const date of ['2024-02-29', '2000-02-29', '1900-02-28', '2026-12-31', '0000-02-29']) {
    assert.equal(validateTaskSlots(JSON.stringify([slot({ date })])), true, date);
  }
  for (const date of [
    '2023-02-29', '1900-02-29', '2024-02-30', '2024-04-31', '2024-00-01',
    '2024-13-01', '2024-01-00', '2024-1-01', '2024-01-1', '2024-01-01T00:00:00'
  ]) {
    assert.equal(validateTaskSlots(JSON.stringify([slot({ date })])), false, date);
  }
});

test('byte and count limits are enforced on input and serialization', () => {
  const exact = '[]' + ' '.repeat(TASK_SLOTS_MAX_BYTES - 2);
  assert.equal(validateTaskSlots(exact), true);
  assert.equal(validateTaskSlots(exact + ' '), false);
  assert.throws(() => parseTaskSlots(exact + ' '), /limit/i);
  assert.equal(validateTaskSlots('["' + 'é'.repeat(TASK_SLOTS_MAX_BYTES / 2) + '"]'), false);

  const many = Array.from({ length: TASK_SLOTS_MAX_COUNT + 1 }, (_, index) =>
    slot({ id: `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}` })
  );
  assert.throws(() => serializeTaskSlots(many), /limit/i);
  assert.equal(validateTaskSlots(JSON.stringify(many)), false);
  // Even within the count bound, a valid slot array can exceed the byte bound.
  assert.throws(() => serializeTaskSlots(many.slice(0, TASK_SLOTS_MAX_COUNT)), /limit/i);
});

test('slot segments use half-open civil-day minutes at midnight', () => {
  const crossing = slot();
  assert.deepEqual(taskSlotSegment(crossing, '2024-02-29'), {
    start: 1410, end: 1440, continuesBefore: false, continuesAfter: true
  });
  assert.deepEqual(taskSlotSegment(crossing, '2024-03-01'), {
    start: 0, end: 30, continuesBefore: true, continuesAfter: false
  });
  assert.equal(taskSlotSegment(crossing, '2024-02-28'), undefined);
  assert.equal(taskSlotSegment(crossing, '2024-03-02'), undefined);
  assert.equal(taskSlotSegment(crossing, '2024-02-30'), undefined);
  assert.deepEqual(taskSlotSegment(slot({ time: '23:00' }), '2024-02-29'), {
    start: 1380, end: 1440, continuesBefore: false, continuesAfter: false
  });
  assert.equal(taskSlotSegment(slot({ time: '23:00' }), '2024-03-01'), undefined);
  assert.deepEqual(taskSlotSegment(slot({ time: '00:00', duration: 1440 }), '2024-02-29'), {
    start: 0, end: 1440, continuesBefore: false, continuesAfter: false
  });
  assert.deepEqual(taskSlotSegment(slot({ time: '23:59', duration: 1440 }), '2024-03-01'), {
    start: 0, end: 1439, continuesBefore: true, continuesAfter: false
  });
});

test('slot segments cross years and daylight-saving transition dates without elapsed-time arithmetic', () => {
  for (const [date, next] of [
    ['2025-12-31', '2026-01-01'],
    ['2026-03-28', '2026-03-29'],
    ['2026-03-29', '2026-03-30'],
    ['2026-10-24', '2026-10-25'],
    ['2026-10-25', '2026-10-26']
  ]) {
    assert.deepEqual(taskSlotSegment(slot({ date }), next), {
      start: 0, end: 30, continuesBefore: true, continuesAfter: false
    });
  }
  assert.equal(taskSlotSegment(slot({ date: '2023-02-29' }), '2023-03-01'), undefined);
  assert.equal(taskSlotSegment(slot({ duration: 1441 }), '2024-03-01'), undefined);
});

test('slot numbers are chronological, stable for ties and local to the original date', () => {
  const early = slot({ time: '09:00', id: '00000000-0000-4000-8000-000000000003' });
  const tieA = slot({ time: '10:00', id: '00000000-0000-4000-8000-000000000001' });
  const tieB = slot({ time: '10:00', id: '00000000-0000-4000-8000-000000000002' });
  const otherDay = slot({ date: '2024-03-01', time: '00:00' });
  const slots = [tieB, otherDay, tieA, early];
  assert.deepEqual([early, tieA, tieB, otherDay].map((s) => taskSlotNumber(slots, s)), [1, 2, 3, 1]);
  assert.deepEqual([early, tieA, tieB].map((s) => taskSlotNumber([...slots].reverse(), s)), [1, 2, 3]);
  assert.deepEqual(slots, [tieB, otherDay, tieA, early]);
});

test('batch slot numbers sort unsorted dates and tied times without changing the input', () => {
  const early = slot({ time: '09:00', id: '00000000-0000-4000-8000-000000000003' });
  const tieA = slot({ time: '10:00', id: 'ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF' });
  const tieB = slot({ time: '10:00', id: 'bcdefabc-defa-4bcd-8efa-bcdefabcdefa' });
  const nextEarly = slot({ date: '2024-03-01', time: '00:00', id: '00000000-0000-4000-8000-000000000004' });
  const nextLate = slot({ date: '2024-03-01', time: '01:00', id: '00000000-0000-4000-8000-000000000005' });
  const slots = [nextLate, tieB, nextEarly, early, tieA];
  const numbers = taskSlotNumbers(slots);
  assert.deepEqual([early, tieA, tieB, nextEarly, nextLate].map((s) => numbers.get(s.id)), [1, 2, 3, 1, 2]);
  for (const s of slots) assert.equal(numbers.get(s.id), taskSlotNumber(slots, s));
  assert.deepEqual(slots, [nextLate, tieB, nextEarly, early, tieA]);
  assert.deepEqual(taskSlotNumbers([]), new Map());
  assert.equal(taskSlotNumber(slots, slot({ time: '09:30' })), 2);
});

test('batch slot numbers agree with individual numbering on a large unsorted collection', () => {
  const slots = Array.from({ length: TASK_SLOTS_MAX_COUNT }, (_, index) =>
    slot({
      id: `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`,
      date: index % 2 ? '2024-02-29' : '2024-03-01',
      time: `${String(index % 24).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}`
    })
  ).reverse();
  const numbers = taskSlotNumbers(slots);
  assert.equal(numbers.size, slots.length);
  for (const index of [0, 1, 123, 1234, slots.length - 1]) {
    assert.equal(numbers.get(slots[index].id), taskSlotNumber(slots, slots[index]));
  }
});
