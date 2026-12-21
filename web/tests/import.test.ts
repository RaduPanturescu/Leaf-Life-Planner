import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { blank } from '../src/lib/model';
test('offline legacy conversion preserves associations, bytes, identity and disabled status', () => {
  mkdirSync('.wrangler', { recursive: true });
  const dir = mkdtempSync('.wrangler/import-test-');
  const owner = crypto.randomUUID(),
    id = crypto.randomUUID(),
    activity = crypto.randomUUID();
  const record = {
    owner,
    id,
    type: 'item',
    created: '2025-01-01',
    updated: '2025-01-02',
    draft: { ...blank('vehicle'), title: "Car's profile" }
  };
  const child = {
    ...record,
    id: activity,
    draft: {
      ...blank('vehicle', '2025-01-03'),
      title: 'Oil',
      details: {
        entity_type: 'activity',
        parent_id: id,
        activity_type: 'maintenance',
        receipts: ['data:image/png;base64,iVBORw0KGgo=']
      }
    }
  };
  const input = [
    { type: 'settings', registration: false },
    {
      type: 'account',
      id: owner,
      email: 'member@example.test',
      name: 'Member',
      active: false,
      admin: false
    },
    record,
    child
  ];
  writeFileSync(dir + '/data.jsonl', input.map((i) => JSON.stringify(i)).join('\n'));
  execFileSync(
    process.execPath,
    [resolve('node_modules/tsx/dist/cli.mjs'), resolve('scripts/convert.ts'), 'data.jsonl'],
    { cwd: dir }
  );
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  db.exec(readFileSync(dir + '/private/import/leaf.sql', 'utf8'));
  assert.equal(db.prepare('SELECT parent FROM items WHERE id=?').get(activity)?.parent, id);
  assert.equal(db.prepare('SELECT active FROM users').get()?.active, 0);
  const file = db.prepare('SELECT * FROM files').get()!;
  assert.equal(file.item, activity);
  assert.equal(readFileSync(dir + '/private/import/' + file.id).toString('base64'), 'iVBORw0KGgo=');
  db.close();
});
