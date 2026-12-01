import { defineConfig } from 'vitest/config';

// BASE_PATH is set by the Pages workflow to "/<repo>/". Capacitor and local dev use "./".
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
