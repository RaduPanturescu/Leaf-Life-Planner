import { error, json } from '@sveltejs/kit';
import { deliveryKind } from '$lib/server/push';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request, locals, platform, url }) => {
  if (request.headers.get('x-leaf-account') !== locals.user.id)
    error(409, 'The signed-in account changed. Reload before continuing.');
  if (locals.demo || !platform?.env.DB) error(503, 'Reminders are unavailable.');
  const kind = await deliveryKind(platform.env.DB, locals.user.id, url.searchParams.get('id') ?? '');
  return json(kind === 'birthday' ? { current: true, type: 'birthday' } : { current: !!kind },
    { headers: { 'cache-control': 'private, no-store' } });
};
