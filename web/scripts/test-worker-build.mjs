import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const adapter = JSON.parse(readFileSync('wrangler.adapter.jsonc', 'utf8'));
assert.equal(config.main, 'src/cron-worker.js');
assert.equal(adapter.main, '.svelte-kit/cloudflare/_worker.js');
assert.notEqual(config.main, adapter.main);
assert.equal(adapter.assets.binding, config.assets.binding);
assert.equal(adapter.assets.directory, config.assets.directory);
assert.deepEqual(config.triggers.crons, ['* * * * *']);
const before = readFileSync(config.main, 'utf8');

for (const args of [['node_modules/vite/bin/vite.js', 'build'], ['scripts/audit-build.mjs']]) {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    throw new Error('Production build failed.');
  }
}
assert.equal(readFileSync(config.main, 'utf8'), before, 'Adapter overwrote the custom Worker');

const options = { entryPoints: [config.main], bundle: true, format: 'esm', platform: 'browser',
  conditions: ['workerd', 'worker', 'browser'], write: false, metafile: true, logLevel: 'silent' };
const production = await build({ ...options, external: ['cloudflare:*', 'node:*'] });
const text = production.outputFiles[0].text;
assert.ok(/runScheduledJobs\(controller,\s*env\d*,\s*runScheduledFx\)/.test(text),
  'Bundled Worker does not invoke both scheduled jobs');
assert.ok(Object.keys(production.metafile.inputs).some((path) => path.endsWith('fx-schedule.ts')));
assert.ok(Object.keys(production.metafile.inputs).some((path) => path.endsWith('push.ts')));

// Evaluate the same bundle with only Cloudflare's runtime import replaced by a local stub.
const executable = await build({ ...options, external: ['node:*'], plugins: [{
  name: 'stub-cloudflare-runtime',
  setup(builder) {
    builder.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'workers', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const env = {}', loader: 'js' }));
  }
}] });
const previousCaches = globalThis.caches;
try {
  globalThis.caches = { default: {} };
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(executable.outputFiles[0].contents).toString('base64');
  const worker = (await import(moduleUrl)).default;
  assert.equal(typeof worker.fetch, 'function');
  assert.equal(typeof worker.scheduled, 'function');
  let task;
  worker.scheduled({ scheduledTime: Date.now() - 86400000 }, { DB: {} }, {
    waitUntil(value) { task = value; }
  });
  assert.ok(task instanceof Promise);
  await task;
} finally {
  if (previousCaches === undefined) delete globalThis.caches;
  else globalThis.caches = previousCaches;
}
console.log('Production Worker preserves its wrapper and exposes fetch and scheduled handlers.');
