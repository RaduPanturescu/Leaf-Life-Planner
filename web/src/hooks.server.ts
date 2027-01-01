import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { error, type Handle, type HandleServerError } from '@sveltejs/kit';
import { address, authenticate, identity, recordActivity } from '$lib/server/auth';
import { defaultColors } from '$lib/model';
const accountReads = new Set([
  '/flight-settings', '/time-sensitive-settings', '/flights', '/flight-colors', '/investments', '/watchlist', '/investment-history'
]);
export const handle: Handle = async ({ event, resolve }) => {
  const { request, url, platform, locals } = event;
  if (!['GET', 'HEAD'].includes(request.method) && request.headers.get('origin') !== url.origin)
    error(403, 'Unexpected origin.');
  const loopback = dev && ['localhost', '127.0.0.1'].includes(url.hostname);
  locals.demo = loopback && url.pathname === '/' && url.searchParams.get('preview') === '1';
  if (locals.demo)
    locals.user = {
      id: 'demo',
      email: 'hello@leaf.app',
      admin: true,
      name: '',
      colors: defaultColors
    };
  else {
    if (!platform?.env.DB) error(503, 'Database unavailable.');
    const bindings = platform.env;
    const local = loopback && env.LEAF_DEV_EMAIL ? address.parse(env.LEAF_DEV_EMAIL) : null;
    const who = local
      ? { email: local, subject: 'local/' + local, issuedAt: Date.now() / 1000 }
      : await identity(
          request.headers.get('Cf-Access-Jwt-Assertion'),
          bindings.ACCESS_TEAM,
          bindings.ACCESS_AUD
        );
    locals.user = await authenticate(bindings.DB, who.email, who.subject, who.issuedAt);
    if ((request.method === 'POST' || (['GET', 'HEAD'].includes(request.method) && accountReads.has(url.pathname))) &&
        request.headers.get('x-leaf-account') !== locals.user.id)
      error(409, 'The signed-in account changed. Reload before continuing.');
    await recordActivity(bindings.DB, locals.user, who.subject, who.issuedAt);
  }
  const response = await resolve(event);
  response.headers.set('cache-control', 'private, no-store');
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'no-referrer');
  response.headers.set('x-frame-options', 'DENY');
  return response;
};
// Never expose database messages, token contents or request bodies.
export const handleError: HandleServerError = () => ({
  message: 'Leaf could not complete this request.'
});
