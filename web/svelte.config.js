import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({
      platformProxy: process.env.LEAF_E2E === '1' ? { persist: { path: '.wrangler/browser-db/v3' } } : {}
    }),
    csrf: { trustedOrigins: [] },
    csp: {
      directives: {
        'default-src': ['self'],
        'script-src': ['self'],
        'object-src': ['none'],
        'base-uri': ['none'],
        'frame-ancestors': ['none'],
        'style-src': ['self', 'unsafe-inline'],
        'img-src': ['self', 'blob:', 'data:'],
        'worker-src': ['self', 'blob:']
      }
    }
  }
};
