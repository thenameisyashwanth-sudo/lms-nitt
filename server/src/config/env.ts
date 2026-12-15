import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (process.env.NODE_ENV === 'test') {
  const testEnv = dotenv.config({
    path: path.resolve(__dirname, '../../.env.test'),
    override: false,
  });
  if (testEnv.error) {
    throw new Error('NODE_ENV=test requires a dedicated server/.env.test configuration.');
  }
} else {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  STUDENT_RECORDS_ENABLED: z.enum(['true', 'false']).default('false').transform(v => v === 'true'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters')
    .default('dev-lms-nitt-access-secret-key-min-32-chars'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters')
    .default('dev-lms-nitt-refresh-secret-key-min-32-chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_FROM: z.string().trim().optional(),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASSWORD: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const config = parsed.data;
if (Boolean(config.SMTP_USER) !== Boolean(config.SMTP_PASSWORD)) {
  throw new Error('SMTP_USER and SMTP_PASSWORD must either both be set or both be omitted.');
}
if (config.SMTP_HOST && !config.SMTP_FROM) {
  throw new Error('SMTP_FROM is required when SMTP_HOST is configured.');
}
if (config.NODE_ENV === 'test') {
  const testDatabase = new URL(config.DATABASE_URL);
  if (
    process.env.LMS_TEST_DATABASE_DISPOSABLE !== 'true' ||
    testDatabase.hostname !== '127.0.0.1' ||
    testDatabase.port !== '55432' ||
    testDatabase.pathname !== '/lms_nitt_test'
  ) {
    throw new Error(
      'Test mode requires LMS_TEST_DATABASE_DISPOSABLE=true and the dedicated loopback lms_nitt_test database on port 55432.'
    );
  }
}
if (config.NODE_ENV === 'production') {
  const secrets = [config.JWT_ACCESS_SECRET, config.JWT_REFRESH_SECRET];
  if (secrets.some(value => value.length < 32 || /^(dev-lms-nitt|change-me)/i.test(value)) || secrets[0] === secrets[1]) {
    throw new Error('Production requires two distinct, randomly generated JWT secrets of at least 32 characters.');
  }
  if (process.env.COOKIE_SECURE === undefined) config.COOKIE_SECURE = true;
}
export const env = config;
