import adapter from '@sveltejs/adapter-cloudflare';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({
      config: 'wrangler.adapter.jsonc',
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
        'img-src': [
          'self',
          'blob:',
          'data:',
          'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/apple-touch-icon-v5.png',
          'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/icon-192.png',
          'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/icon-512.png',
          'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/icon-maskable.png',
          'https://raw.githubusercontent.com/RaduPanturescu/Leaf-Life-Planner/04f01fdb8fe221b66f3748786b4d134546567b68/web/static/icon.svg'
        ],
        'worker-src': ['self', 'blob:']
      }
    }
  }
};
