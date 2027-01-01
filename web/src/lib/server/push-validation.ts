import { z } from 'zod';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const key = (bytes: number) => z.string().regex(/^[A-Za-z0-9_-]+$/).refine((value) => {
  try {
    const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return raw.length === bytes && (bytes !== 65 || raw.charCodeAt(0) === 4);
  } catch { return false; }
});

export function validPushEndpoint(value: string) {
  try {
    if (value.length > 2048) return false;
    const url = new URL(value);
    const host = url.hostname;
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      !url.hash && url.href === value &&
      (host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' ||
       host === 'push.services.mozilla.com' ||
       (host.endsWith('.push.apple.com') && host !== '.push.apple.com' &&
        /^[a-z0-9.-]+$/.test(host)));
  } catch { return false; }
}

export const pushSettingsSchema = z.strictObject({
  id: z.uuid(),
  endpoint: z.string().refine(validPushEndpoint),
  p256dh: key(65),
  auth: key(16),
  timezone: z.string().min(1).max(100).refine((zone) => {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; }
    catch { return false; }
  }),
  eventEnabled: z.boolean(),
  todoEnabled: z.boolean(),
  eventTime: time,
  todoTime: time,
  birthdayEnabled: z.boolean().optional(),
  birthdayTime: time.optional()
});
