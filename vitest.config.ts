import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  // Playwright specs live in e2e/ and run with `npm run test:e2e`.
  test: { exclude: ['**/node_modules/**', 'e2e/**'] },
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
});
