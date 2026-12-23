import { defineConfig, devices } from "@playwright/test";

const PORT = 3200;
// Set E2E_DATABASE_URL to a freshly filled test database to run everything on PostgreSQL. The tests change its data.
const DATABASE = process.env.E2E_DATABASE_URL ?? "";
const SOURCE = DATABASE ? "database" : "mock";
// A separate server with fresh data on every run. Your own .data folder is never touched.
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  outputDir: "test-results",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // Two keeps the dev server steady on a laptop with 8 GB of memory.
  workers: 2,
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, baseURL: `http://localhost:${PORT}`, screenshot: "only-on-failure" },
  webServer: {
    command: `node tests/e2e/clean.mjs && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 90_000,
    reuseExistingServer: false,
    env: { LMS_E2E: "1", DATA_DIR: "test-results/data", STORAGE_DIR: "test-results/data/uploads", DATABASE_URL: DATABASE, DEMO_LOGIN: "true", DEMO_DATE: "2026-10-15T10:40", AUTH_SECRET: "e2e-only-secret-not-used-anywhere-else", AUTH_URL: `http://localhost:${PORT}`, AUTH_TRUST_HOST: "true", AUTH_GOOGLE_ID: "", AUTH_GOOGLE_SECRET: "", MIS_MODE: "portal", MIS_PORTAL_URL: "", TIMETABLE_PORTAL_URL: "", PHD_PORTAL_URL: "", CAMPUS_DATABASE_URL: "", CAMPUS_MODE: SOURCE, TIMETABLE_MODE: SOURCE, PHD_MODE: SOURCE },
  },
});
