import { error } from '@sveltejs/kit';
import { spend } from '$lib/server/storage';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async ({ locals, platform, params }) => {
  const { DB, FILES } = platform!.env;
  const file = await DB.prepare(
    `SELECT f.mime FROM files f WHERE f.id=? AND f.owner=? AND f.state='ready'
     AND (f.item IS NOT NULL OR EXISTS (SELECT 1 FROM users u WHERE u.id=f.owner AND u.picture=f.id))`
  )
    .bind(params.id, locals.user.id)
    .first<{ mime: string }>();
  if (!file) error(404, 'File unavailable.');
  await spend(DB, 0, 1);
  const obj = await FILES.get(params.id);
  if (!obj) error(404, 'File unavailable.');
  return new Response(obj.body as unknown as ReadableStream, {
    headers: {
      'Content-Type': file.mime,
      'Content-Disposition':
        file.mime === 'application/pdf' ? 'attachment; filename="leaf.pdf"' : 'inline',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin'
    }
  });
};
