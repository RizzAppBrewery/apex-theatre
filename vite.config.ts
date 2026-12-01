import { defineConfig } from 'vite';

// BASE_PATH is set by the Pages workflow to "/<repo>/". Capacitor and local dev use "./".
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1500,
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as any);
