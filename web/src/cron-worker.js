import app from '../.svelte-kit/cloudflare/_worker.js';
import { runScheduledJobs } from './lib/server/push';
import { runScheduledFx } from './lib/server/fx-schedule';

export default {
  fetch: app.fetch,
  scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduledJobs(controller, env, runScheduledFx));
  }
};
