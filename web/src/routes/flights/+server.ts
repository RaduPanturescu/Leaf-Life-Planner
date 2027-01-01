import { error, json } from '@sveltejs/kit';
import { flightCommand } from '$lib/flights';
import { changeFlights, flights } from '$lib/server/flights';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };

export const GET: RequestHandler = async ({ platform, locals }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Flights unavailable in preview.');
  return json({ flights: await flights(platform.env.DB, locals.user.id) }, { headers });
};

export const POST: RequestHandler = async ({ platform, locals, request }) => {
  if (locals.demo || !platform?.env.DB) error(503, 'Flights unavailable in preview.');
  if (request.headers.get('x-leaf-account') !== locals.user.id)
    error(409, 'The signed-in account changed. Reload before continuing.');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? ''))
    error(415, 'Expected JSON.');
  const reader = request.body?.getReader();
  if (!reader) error(400, 'Expected JSON.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 65536) {
      await reader.cancel();
      error(413, 'Request too large.');
    }
    chunks.push(value);
  }
  let input: unknown;
  try {
    const body = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    error(400, 'Malformed JSON.');
  }
  const parsed = flightCommand.safeParse(input);
  if (!parsed.success) error(400, 'Invalid flight command.');
  return json({ flights: await changeFlights(platform.env.DB, locals.user.id, parsed.data) }, { headers });
};
