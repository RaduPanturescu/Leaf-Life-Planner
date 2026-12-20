import { dev } from '$app/environment';
import { planner, administration } from '$lib/server/read';
import { blank, type Snapshot, type Item } from '$lib/model';
import { dayKey, shift } from '$lib/domain';
import type { PageServerLoad } from './$types';
export const load: PageServerLoad = async ({ locals, platform }): Promise<Snapshot> => {
  const { user, demo } = locals;
  if (demo) {
    const items: Item[] = ['Plan the week', 'Coffee with Anna', 'Pick up groceries'].map((title, i) => ({
      ...blank(i === 0 ? 'todo' : i === 1 ? 'event' : 'shopping', shift(dayKey(), i === 2 ? 1 : 0)),
      title,
      id: crypto.randomUUID(),
      files: [],
      created_at: '',
      updated_at: ''
    }));
    return {
      demo,
      local: true,
      user,
      items,
      admin: {
        registration: true,
        usage: { used: 0, reserved: 0, cap: 8e9, rate: 0.015, writes: 0, reads: 0 },
        accounts: [
          {
            id: user.id,
            email: user.email,
            allowed: true,
            enrolled: true,
            admin: true,
            active: true,
            bytes: 0
          }
        ]
      }
    };
  }
  const env = platform!.env;
  const [items, admin] = await Promise.all([planner(env.DB, user.id), administration(env, user)]);
  const quota =
    admin?.usage ??
    (await env.DB.prepare(
      'SELECT cap,(SELECT coalesce(sum(bytes),0) FROM files) AS used FROM settings WHERE id=1'
    ).first<{ cap: number; used: number }>());
  const ratio = quota ? quota.used / quota.cap : 0;
  const spaceWarning =
    ratio >= 1
      ? 'File uploads paused.'
      : ratio >= 0.95
        ? 'Attachment storage is almost full.'
        : ratio >= 0.8 && user.admin
          ? 'Over 80% of storage is in use.'
          : undefined;
  return { demo, local: dev, user, items, admin, spaceWarning };
};
