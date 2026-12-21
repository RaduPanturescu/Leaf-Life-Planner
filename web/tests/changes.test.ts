import assert from 'node:assert/strict';
import { test } from 'node:test';
import { change, project, resolveCommand, splitAfterFailure } from '../src/lib/changes';
import { blank, defaultColors, type Snapshot } from '../src/lib/model';
import { command } from '../src/lib/server/validation';

const initial: Snapshot = {
  user: { id: 'local', name: 'Test', email: 'test@example.com', colors: defaultColors, admin: false },
  items: [],
  local: true,
  demo: false
};
const save = { op: 'save' as const, item: { ...blank('document'), title: 'Passport' }, keep: [] };

test('a follow-up save keeps a pending upload and resolves its version after confirmation', (t) => {
  const file = new File(['file'], 'doc.pdf', { type: 'application/pdf' });
  const first = change(save, [file], true);
  const aliases = new Map<string, string>();
  const visible = project(initial, first, aliases);
  const { id, updated_at, files } = visible.items[0];
  const preview = files[0].id;
  t.after(() => URL.revokeObjectURL(preview));
  assert.match(preview, /^blob:/);
  assert.ok(command.safeParse(first.command).success);
  const edit = change(
    { ...save, id, version: updated_at, keep: [preview], item: { ...save.item, title: 'Updated' } },
    [],
    true
  );
  assert.equal(project(visible, edit, aliases).items[0].files[0].id, preview);
  const receipt = {
    id,
    updated_at: new Date().toISOString(),
    added: [{ ...files[0], id: crypto.randomUUID() }]
  };
  aliases.set(first.version, receipt.updated_at);
  aliases.set(preview, receipt.added[0].id);
  const confirmed = project(initial, first, aliases, receipt);
  const next = resolveCommand(edit.command, aliases);
  assert.ok(command.safeParse(next).success);
  assert.equal(command.safeParse({ ...next, createId: id }).success, false);
  assert.equal(command.safeParse({ ...save, createId: 'invalid' }).success, false);
  assert.deepEqual(next, { ...edit.command, version: receipt.updated_at, keep: [receipt.added[0].id] });
  assert.deepEqual(project(confirmed, edit, aliases).items[0].files, receipt.added);
  assert.deepEqual(initial.items, []);
});

test('rejecting a new record cancels dependent activities without cancelling unrelated edits', () => {
  const first = change(save, [], true);
  const parent = project(initial, first, new Map()).items[0];
  const child = change(
    { ...save, item: { ...save.item, details: { entity_type: 'activity', parent_id: parent.id } } },
    [],
    true
  );
  const remove = change({ op: 'delete', id: parent.id }, [], false);
  const other = change({ op: 'profile', name: 'New name' }, [], false);
  assert.deepEqual(splitAfterFailure(first, [other, child, remove]), {
    pending: [other],
    cancelled: [first, child, remove]
  });
});
