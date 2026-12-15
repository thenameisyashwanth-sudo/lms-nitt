import { defineConfig } from 'vitest/config';
import dotenv from 'dotenv';

const testEnv = dotenv.config({ path: '.env.test', override: true });
if (testEnv.error) {
  throw new Error('Database tests require server/.env.test copied from server/.env.test.example.');
}

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // Integration suites share seeded accounts and revoke their sessions.
    fileParallelism: false,
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    setupFiles: ['./tests/testDatabaseGuard.ts'],
    // Test files share seeded users and mutate their passwords, tokens, and assignments.
    fileParallelism: false,
  },
});
