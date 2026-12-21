/** Publish a private migration manifest through the local Wrangler CLI. No shell interpolation. */
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const [mode, bucket] = process.argv.slice(2);
if (!['--local', '--remote'].includes(mode) || !/^[a-z0-9-]{3,63}$/.test(bucket || ''))
  throw Error('Provide --local or --remote and a bucket name');
const dir = 'private/import/';
const rows = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'));
for (const { id, sha256 } of rows) {
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    createHash('sha256')
      .update(readFileSync(dir + id))
      .digest('hex') !== sha256
  )
    throw Error('Invalid object or checksum');
}
for (const { id, sha256 } of rows) {
  const call = (operation, ...args) =>
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url)),
        'r2',
        'object',
        operation,
        bucket + '/' + id,
        mode,
        ...args
      ],
      { maxBuffer: 8000000 }
    );
  call('put', '--file', dir + id);
  if (createHash('sha256').update(call('get', '--pipe')).digest('hex') !== sha256)
    throw Error('Stored bytes did not match ' + id);
}
console.log('Verified objects:', rows.length);
