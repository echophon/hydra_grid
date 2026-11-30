import { defineConfig } from 'vite';
import { presetsServer } from './presets-server.js';

declare const process: { env: Record<string, string | undefined> };
const presets = process.env.HYDRA_GRID_PRESETS ?? new URL('./presets', import.meta.url).pathname.replace(/%20/g, ' ');

export default defineConfig({
  plugins: presets === 'off' ? [] : [presetsServer(presets)],
  define: { global: 'globalThis' }, // hydra-synth's dependencies expect node's global
  server: { port: 5180, watch: { ignored: ['**/presets/**', '**/test-results/**'] } },
  preview: { port: 5180 },
  test: { include: ['test/**/*.test.ts'] },
} as any);
