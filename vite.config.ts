import { defineConfig } from 'vite';
export default defineConfig({
  define: { global: 'globalThis' }, // hydra-synth's dependencies expect node's global
  server: { port: 5180 },
  preview: { port: 5180 },
  test: { include: ['test/**/*.test.ts'] },
} as any);
