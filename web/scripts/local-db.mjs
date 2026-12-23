// Starts a PostgreSQL just for this project, in .data/postgres on port 5433, and fills it the first time.
// It does not touch any other PostgreSQL on this computer. Stop it with: npm run db:stop
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.env.LOCAL_DB_DIR ?? ".data/postgres"), DATA = path.join(ROOT, "data"), KEY = path.join(ROOT, "password"), PORT = process.env.LOCAL_DB_PORT ?? "5433";
const exe = process.platform === "win32" ? ".exe" : "";
function findBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const base = process.platform === "win32" ? "C:/Program Files/PostgreSQL" : "/usr/lib/postgresql";
  const versions = existsSync(base) ? readdirSync(base).filter((v) => existsSync(path.join(base, v, "bin", `initdb${exe}`))).sort((a, b) => Number(b) - Number(a)) : [];
  if (versions[0]) return path.join(base, versions[0], "bin");
  if (spawnSync("initdb", ["--version"]).status === 0) return "";
  console.error("PostgreSQL is not installed. Install version 15 or later from https://www.postgresql.org/download/ and run this again.\nIf it is installed somewhere unusual, set PG_BIN to its bin folder.");
  process.exit(1);
}
const bin = findBin();
const tool = (name) => path.join(bin, name + exe);
const running = () => existsSync(DATA) && spawnSync(tool("pg_ctl"), ["-D", DATA, "status"]).status === 0;

if (process.argv[2] === "stop") {
  if (running()) execFileSync(tool("pg_ctl"), ["-D", DATA, "-m", "fast", "stop"], { stdio: "ignore" });
  console.log("The local database is stopped.");
  process.exit(0);
}
if (!existsSync(path.join(DATA, "PG_VERSION"))) {
  mkdirSync(ROOT, { recursive: true });
  writeFileSync(KEY, randomBytes(18).toString("hex"), { mode: 0o600 });
  try { execFileSync(tool("initdb"), ["-D", DATA, "-U", "lms", "-A", "scram-sha-256", `--pwfile=${KEY}`, "-E", "UTF8", "--locale=C"], { stdio: ["ignore", "ignore", "inherit"] }); }
  catch (e) { rmSync(DATA, { recursive: true, force: true }); throw e; }
}
if (!running()) {
  // Output goes to a file: an inherited pipe would keep this command from ending.
  const r = spawnSync(tool("pg_ctl"), ["-D", DATA, "-l", path.join(ROOT, "server.log"), "-o", `-p ${PORT} -c listen_addresses=127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  if (r.status) { console.error(`PostgreSQL did not start. The reason is in ${path.join(ROOT, "server.log")}`); process.exit(1); }
}
const env = { ...process.env, PGPASSWORD: readFileSync(KEY, "utf8").trim() };
const url = `postgresql://lms:${env.PGPASSWORD}@127.0.0.1:${PORT}/nitt_common`;
const psql = (db, sql) => execFileSync(tool("psql"), ["-h", "127.0.0.1", "-p", PORT, "-U", "lms", "-d", db, "-tAc", sql], { env }).toString().trim();
if (psql("postgres", "select 1 from pg_database where datname = 'nitt_common'") !== "1") psql("postgres", "create database nitt_common");
const run = (script) => { const r = spawnSync(`npm run -s ${script}`, { shell: true, stdio: "inherit", env: { ...process.env, DATABASE_URL: url } }); if (r.status) process.exit(r.status); };
run("db:push");
if (psql("nitt_common", "select count(*) from pg_namespace where nspname = 'campus'") === "0") run("db:campus-demo");
if (psql("nitt_common", "select count(*) from lms.users") === "0") run("db:seed");

if (process.argv.includes("--print")) { console.log(url); process.exit(0); }
// Point the app at it. Only blank or demo values in .env.local are replaced.
const FILE = process.env.ENV_FILE ?? ".env.local";
let text = readFileSync(existsSync(FILE) ? FILE : ".env.example", "utf8");
const set = (key, value, replaceable) => {
  const line = new RegExp(`^${key}=(.*)$`, "m"), found = line.exec(text);
  if (!found) text = `${text.trimEnd()}\n${key}=${value}\n`;
  else if (replaceable.test(found[1].trim())) text = text.replace(line, `${key}=${value}`);
  else if (found[1].trim() !== value) console.log(`${key} in ${FILE} already has another value, so it was left as it is.`);
};
set("DATABASE_URL", url, /^$|@127\.0\.0\.1:5433\/nitt_common$/);
for (const k of ["CAMPUS_MODE", "TIMETABLE_MODE", "PHD_MODE"]) set(k, "database", /^(|mock)$/);
// Settings from before MIS became a link
set("MIS_MODE", "portal", /^(|mock)$/);
set("MIS_PORTAL_URL", "https://misreg.nitt.edu/STUDENTREG", /^(|https:\/\/misnew\.nitt\.edu\/)$/);
writeFileSync(FILE, text);
console.log(`\nThe local database is running and ${FILE} points at it. Start the app with: npm run dev`);
