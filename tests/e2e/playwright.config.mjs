// Playwright end-to-end tests for the 3D city.  BASE_URL=http://127.0.0.1:8788 npm run test:city
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  timeout: 240_000,
  use: {
    baseURL: process.env.BASE_URL || 'https://seenwingoo-online.punseen.workers.dev',
    viewport: { width: 1100, height: 640 },
    serviceWorkers: 'block',
    // software WebGL, so the tests also run on machines without a GPU
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
});
