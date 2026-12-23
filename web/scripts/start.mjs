// Starts the LMS from the main folder: npm run dev. The first time, it also installs the libraries and writes .env.local.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const web = path.join(import.meta.dirname, "..");
const npm = (...args) => spawnSync(["npm", ...args].join(" "), { cwd: web, shell: true, stdio: "inherit" }).status ?? 1;

// npm writes this file last, so it is missing after an install that was interrupted.
if (!existsSync(path.join(web, "node_modules", ".package-lock.json"))) {
  console.log("First run: installing the libraries. This takes a few minutes.");
  const failed = npm("ci");
  if (failed) process.exit(failed);
}
const env = path.join(web, ".env.local");
if (!existsSync(env)) {
  const example = readFileSync(path.join(web, ".env.example"), "utf8");
  writeFileSync(env, example.replace(/^AUTH_SECRET=.*$/m, `AUTH_SECRET=${randomBytes(32).toString("base64url")}`));
  console.log("Wrote web/.env.local with demo settings and a new secret.");
}
process.exit(npm("run", "dev", ...(process.argv.length > 2 ? ["--", ...process.argv.slice(2).filter((a) => /^[\w-]+$/.test(a))] : [])));
