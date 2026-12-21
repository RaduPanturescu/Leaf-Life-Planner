import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
export default defineConfig({
  plugins: [sveltekit()],
  optimizeDeps: { include: ['pdf-lib'] },
  server: {
    host: '127.0.0.1',
    // File changes during a Playwright run must not reload the app mid-interaction.
    ...(process.env.LEAF_E2E === '1' ? { hmr: false, watch: null } : {}),
    fs: {
      deny: [
        '.env',
        '.env.*',
        '**/.dev.vars*',
        '**/.wrangler/**',
        '**/private/**',
        '**/*.{crt,pem,key}',
        '**/.git/**'
      ]
    }
  },
  worker: { format: 'es' }
});
