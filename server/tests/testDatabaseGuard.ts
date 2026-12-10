import { URL } from 'node:url';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Tests require DATABASE_URL from server/.env.test.');
}

const database = new URL(databaseUrl);
if (
  process.env.NODE_ENV !== 'test' ||
  process.env.LMS_TEST_DATABASE_DISPOSABLE !== 'true' ||
  database.hostname !== '127.0.0.1' ||
  database.port !== '55432' ||
  database.pathname !== '/lms_nitt_test'
) {
  throw new Error(
    'Refusing to run database tests unless NODE_ENV=test and DATABASE_URL targets the explicitly disposable loopback lms_nitt_test database on port 55432.'
  );
}
