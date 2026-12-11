import { defineConfig, devices } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173';
const configDirectory = dirname(fileURLToPath(import.meta.url));
const serverDirectory = resolve(configDirectory, '../server');
const testEnvPath = resolve(serverDirectory, '.env.test');

if (!existsSync(testEnvPath)) {
  throw new Error('Playwright requires server/.env.test copied from server/.env.test.example.');
}

const testEnv = dotenv.parse(readFileSync(testEnvPath));
const testDatabaseUrl = testEnv.DATABASE_URL;
if (!testDatabaseUrl || testEnv.NODE_ENV !== 'test' || testEnv.LMS_TEST_DATABASE_DISPOSABLE !== 'true') {
  throw new Error('Playwright requires a guarded disposable database configured in server/.env.test.');
}

const testDatabase = new URL(testDatabaseUrl);
if (
  testDatabase.hostname !== '127.0.0.1' ||
  testDatabase.port !== '55432' ||
  testDatabase.pathname !== '/lms_nitt_test'
) {
  throw new Error('Playwright refuses to start unless server/.env.test targets lms_nitt_test on 127.0.0.1:55432.');
}

const appOrigin = new URL(baseURL).origin;
const appHostname = new URL(baseURL).hostname;
if (!['localhost', '127.0.0.1'].includes(appHostname)) {
  throw new Error('Playwright must use a loopback PLAYWRIGHT_BASE_URL.');
}

const apiPort = '4400';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'npm run dev',
      cwd: serverDirectory,
      url: `http://127.0.0.1:${apiPort}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...testEnv,
        NODE_ENV: 'test',
        PORT: apiPort,
        CORS_ORIGIN: appOrigin,
        LMS_TEST_DATABASE_DISPOSABLE: 'true',
      },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
      cwd: configDirectory,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: {
        LMS_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
      },
    },
  ],
});
