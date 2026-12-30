import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  // Playwright specs live in e2e/ and run with `npm run test:e2e`.
  // integration/ hits a real backend and changes data: only `npm run test:integration` runs it.
  test: {
    exclude: ['**/node_modules/**', 'e2e/**', ...(process.env.npm_lifecycle_event === 'test:integration' ? [] : ['integration/**'])],
  },
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
});
