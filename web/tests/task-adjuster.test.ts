import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank, type Item } from '../src/lib/model';
import { serializeTaskSlots, taskSlotSegment, type TaskSlot } from '../src/lib/ongoing';
import { taskAdjustment } from '../src/lib/task-adjuster';
import { parseTaskDuration } from '../src/lib/time';
import { command } from '../src/lib/server/validation';

const slot = (id: number, time: string, duration = 60, date = '2026-03-10'): TaskSlot => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  date, time, duration, completed: false
});
const item = (id: string, slots: TaskSlot[]): Item => ({
  ...blank('todo'), title: id, details: { task_slots: serializeTaskSlots(slots) },
  id, files: [], created_at: '', updated_at: '2026-01-01T00:00:00.000Z'
});
const local = (day: number, hour: number, minute: number) => new Date(2026, 2, day, hour, minute);

test('completion records actual duration and cascades overlapping tasks while preserving durations', () => {
  const first = slot(1, '10:00'), same = slot(2, '10:15', 45), second = slot(3, '10:30', 30);
  const future = slot(4, '12:00', 60), unaffected = slot(5, '14:00');
  const a = item('a', [first, same, future, unaffected]);
  const b = item('b', [second]);
  const plan = taskAdjustment([a, b], a, first, local(10, 11, 30));
  assert.equal(plan.kind, 'adjusted');
  if (plan.kind !== 'adjusted') return;
  assert.deepEqual(plan.slots.get('a'), [
    { ...first, duration: 90, completed: true },
    { ...same, time: '11:30' },
    { ...future, time: '12:45' },
    unaffected
  ]);
  assert.deepEqual(plan.slots.get('b'), [{ ...second, time: '12:15' }]);
  assert.equal(first.completed, false);
  assert.equal(same.time, '10:15');
});

test('completion supports short durations, midnight, early completion and the 24-hour limit', () => {
  const first = slot(1, '23:50');
  const next = slot(2, '23:55', 30);
  const entry = item('a', [first, next]);
  const overnight = taskAdjustment([entry], entry, first, local(11, 0, 10));
  assert.equal(overnight.kind, 'adjusted');
  if (overnight.kind !== 'adjusted') return;
  assert.deepEqual(overnight.slots.get('a'), [
    { ...first, duration: 20, completed: true },
    { ...next, date: '2026-03-11', time: '00:10' }
  ]);
  const short = taskAdjustment([entry], entry, first, local(10, 23, 52));
  assert.equal(short.kind, 'adjusted');
  if (short.kind !== 'adjusted') return;
  const adjusted = short.slots.get('a')![0];
  assert.equal(adjusted.duration, 2);
  assert.equal(taskSlotSegment(adjusted, adjusted.date)?.end, 1432);
  assert.equal(parseTaskDuration('00:02', 1), 2);
  assert.equal(parseTaskDuration('00:02'), undefined);
  assert.equal(taskAdjustment([entry], entry, first, local(10, 23, 49)).kind, 'early');
  assert.equal(taskAdjustment([entry], entry, first, local(11, 23, 51)).kind, 'too_long');
  const sameMinute = taskAdjustment([entry], entry, first, local(10, 23, 50));
  assert.equal(sameMinute.kind, 'adjusted');
  if (sameMinute.kind === 'adjusted') assert.equal(sameMinute.slots.get('a')![0].duration, 1);
});

test('completed, earlier and non-overlapping occurrences are left unchanged', () => {
  const first = slot(1, '10:00');
  const earlier = slot(2, '09:00', 120);
  const done = { ...slot(3, '10:15'), completed: true };
  const later = slot(4, '14:00');
  const entry = item('a', [first, earlier, done, later]);
  const plan = taskAdjustment([entry], entry, first, local(10, 11, 0));
  assert.equal(plan.kind, 'adjusted');
  if (plan.kind === 'adjusted')
    assert.deepEqual(plan.slots.get('a'), [{ ...first, completed: true }, earlier, done, later]);
});

test('a task starting exactly at completion does not reschedule unrelated overlaps', () => {
  const first = slot(1, '09:00');
  const boundary = slot(2, '10:00');
  const unrelated = slot(3, '10:30');
  const a = item('a', [first]);
  const b = item('b', [boundary, unrelated]);
  const plan = taskAdjustment([a, b], a, first, local(10, 10, 0));
  assert.equal(plan.kind, 'adjusted');
  if (plan.kind === 'adjusted') assert.deepEqual([...plan.slots.keys()], ['a']);
});

test('atomic adjustment command rejects duplicate or invalid entries', () => {
  const draft = { ...blank('todo'), title: 'Task' };
  const update = { id: crypto.randomUUID(), version: 'v1', item: draft };
  const schedule = [{ id: update.id, version: update.version }];
  assert.equal(command.safeParse({ op: 'task_adjust', items: [update], schedule }).success, true);
  assert.equal(command.safeParse({ op: 'task_adjust', items: [update, update], schedule }).success, false);
  assert.equal(command.safeParse({ op: 'task_adjust', items: [update], schedule: [...schedule, ...schedule] }).success, false);
  assert.equal(command.safeParse({ op: 'task_adjust', items: [{ ...update, item: { ...draft, date: '2026-01-01' } }], schedule }).success, false);
});
