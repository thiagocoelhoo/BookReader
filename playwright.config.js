import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:5187',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    reducedMotion: 'reduce',
    viewport: { width: 1100, height: 800 },
  },
  webServer: { command: 'npm run dev -- --port 5187 --strictPort', url: 'http://127.0.0.1:5187', reuseExistingServer: !process.env.CI },
});
