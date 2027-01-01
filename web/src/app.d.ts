import type { Member } from './lib/model';
declare global {
  namespace App {
    /** Runtime bindings, available only to server handlers. */
    interface Platform {
      env: {
        DB: D1Database;
        FILES: R2Bucket;
        ACCESS_TEAM: string;
        ACCESS_AUD: string;
        R2_SUBSCRIBED_BEFORE_2027?: string;
        TWELVE_DATA_API_KEY?: string;
        VAPID_PUBLIC_KEY?: string;
        VAPID_PRIVATE_KEY?: string;
        VAPID_SUBJECT?: string;
      };
    }
    interface Locals {
      user: Member;
      demo: boolean;
    }
  }
}
export {};
