/** Build the CI-only config after the client bundle has passed its audit. */
import { readFileSync, writeFileSync } from 'node:fs';

function setting(key, pattern, fallback = '') {
  const value = process.env[key]?.trim() || fallback;
  if (!pattern.test(value)) throw new Error('Check the GitHub Actions variable ' + key);
  return value;
}

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const database = config.d1_databases[0];
const bucket = config.r2_buckets[0];
const name = /^[a-zA-Z0-9_-]+$/;
config.name = setting('LEAF_WORKER_NAME', name);
database.database_name = setting('LEAF_D1_NAME', name);
database.database_id = setting(
  'LEAF_D1_ID',
  /^(?!0{8}-0{4}-0{4}-0{4}-0{12}$)[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
);
bucket.bucket_name = setting('LEAF_R2_BUCKET', /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/);
config.vars = {
  ACCESS_TEAM: setting('LEAF_ACCESS_TEAM', /^[a-z0-9-]+$/),
  ACCESS_AUD: setting('LEAF_ACCESS_AUD', /^[a-f\d]{64}$/i),
  R2_SUBSCRIBED_BEFORE_2027: setting('LEAF_R2_SUBSCRIBED_BEFORE_2027', /^(true|false)$/, 'false')
};
config.preview_urls = false;
writeFileSync('wrangler.ci.jsonc', JSON.stringify(config, null, 2), { flag: 'wx' });
