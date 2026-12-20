/** Check production packaging without reading or printing any credentials. */
import { readFileSync, readdirSync } from 'node:fs';
const root = '.svelte-kit/cloudflare';
const deny =
  /PRIVATE KEY-----|CLOUDFLARE_API_TOKEN|GOOGLE_CLIENT_SECRET|LEAF_DEV_EMAIL|ACCESS_AUD|Cf-Access-Jwt-Assertion|DATABASE_URL|BEGIN (?:RSA |EC )?PRIVATE/;
for (const path of readdirSync(root, { recursive: true })) {
  if (!/\.(?:js|json|map|html|css|txt)$/.test(path) || path === '_worker.js') continue;
  if (deny.test(readFileSync(root + '/' + path, 'utf8'))) throw Error('Review client asset ' + path);
}
const hook = readFileSync('.svelte-kit/output/server/entries/hooks.server.js', 'utf8');
if (hook.includes('LEAF_DEV_EMAIL') || !hook.includes('Cf-Access-Jwt-Assertion'))
  throw Error('Unexpected production authentication hook');
console.log('Production Access hook present. No known server-only markers in client assets.');
