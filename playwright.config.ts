import { defineConfig } from '@playwright/test';
const serve = (port: number, presets: string) => ({ command: `npx vite --port ${port} --strictPort`, url: `http://localhost:${port}`, reuseExistingServer: false, env: { HYDRA_GRID_PRESETS: presets } });
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://localhost:5181', channel: 'chrome', viewport: { width: 1280, height: 860 } },
  webServer: [serve(5181, 'off'), serve(5182, 'test-results/presets')], // tests never touch the project's own presets
});
