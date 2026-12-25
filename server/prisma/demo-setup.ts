import { execFileSync } from 'node:child_process';
import { env } from '../src/config/env.js';

const url = new URL(env.DATABASE_URL);
if (!['development','test'].includes(env.NODE_ENV) ||
    !['localhost','127.0.0.1','[::1]'].includes(url.hostname) ||
    !/^departments_qa_[a-z0-9_]+$/.test(url.searchParams.get('schema') ?? '')) {
  throw new Error('Use a disposable local departments_qa_ schema for the demonstration.');
}
for (const step of ['prisma:deploy','prisma:seed','prisma:demo-departments']) {
  execFileSync(process.execPath, [process.env.npm_execpath!, 'run', step], {stdio:'inherit'});
}
execFileSync(process.execPath, ['--import','tsx','prisma/verify-departments.ts'], {
  stdio:'inherit', env:{...process.env, NODE_ENV:'test'},
});
