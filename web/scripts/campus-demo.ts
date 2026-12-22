/** Creates a stand-in "campus" schema with fictional data. It refuses to run where that schema already exists. */
import { config } from "dotenv";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
config({ path: [".env.local", ".env"], quiet: true });
// Start from the original demo data, not from what someone clicked in the JSON demo on this computer.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "lms-demo-"));

async function main() {
  const { CAMPUS_VIEWS } = await import("../src/lib/integrations/campus/contract");
  const { campusRows } = await import("../src/lib/integrations/mock/campus-rows");
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  if ((await db.query("select 1 from pg_namespace where nspname = 'campus'")).rowCount) throw new Error("This database already has a campus schema, so nothing was changed.");
  const rows = await campusRows();
  await db.query("begin");
  await db.query("create schema campus");
  for (const v of CAMPUS_VIEWS) {
    await db.query(`create table campus.${v.name} (${v.columns.map((c) => `${c.name} ${c.type}${c.null ? "" : " not null"}`).join(", ")}, primary key (${v.key.join(", ")}))`);
    // json_populate_recordset turns the JSON values into the column types of the table.
    await db.query(`insert into campus.${v.name} select * from json_populate_recordset(null::campus.${v.name}, $1)`, [JSON.stringify(rows[v.name])]);
  }
  await db.query("create index on campus.enrolments (roll_no); create index on campus.students (class_id); create index on campus.students (department_id); create index on campus.offerings (faculty_id); create index on campus.offerings (department_id); create index on campus.timetable_entries (offering_id)");
  await db.query("commit");
  await db.query("analyze");
  await db.end();
  console.log(`Demo campus data loaded: ${Object.entries(rows).map(([k, r]) => `${k} ${r.length}`).join(", ")}.`);
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
