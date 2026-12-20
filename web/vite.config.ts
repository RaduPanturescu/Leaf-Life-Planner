import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
export default defineConfig({
  plugins: [sveltekit()],
  optimizeDeps: { include: ['pdf-lib'] },
  server: {
    host: '127.0.0.1',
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
