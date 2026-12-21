import { error, json } from '@sveltejs/kit';
import { command } from '$lib/server/validation';
import { mutate } from '$lib/server/write';
import type { RequestHandler } from './$types';
export const POST: RequestHandler = async ({ locals, platform, request }) => {
  const len = Number(request.headers.get('content-length'));
  if (!Number.isInteger(len) || len <= 0 || len > 12000000) error(413, 'Save up to 12 MB at a time.');
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data'))
    error(400, 'Invalid form.');
  const form = await request.formData();
  let input: unknown;
  try {
    input = JSON.parse(String(form.get('command')));
  } catch {
    error(400, 'Malformed command.');
  }
  const parsed = command.safeParse(input);
  if (!parsed.success) error(400, 'Check the entry type, dates, amounts and field lengths.');
  const uploads = form.getAll('files');
  if (!uploads.every((f) => f instanceof File)) error(400, 'Invalid upload.');
  const result = await mutate(platform!.env, locals.user, parsed.data, uploads);
  return json(typeof result === 'object' ? { message: '', saved: result } : { message: result || '' });
};
