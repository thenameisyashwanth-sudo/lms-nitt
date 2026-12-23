import "server-only";
import pg from "pg";
import type { z } from "zod";
import { nowIso } from "@/lib/clock";
import { CAMPUS_VIEWS, type View } from "./campus/contract";
import { IntegrationError, type HealthReport, type IntegrationSystem } from "./shared";

const shared = globalThis as unknown as { __campusPool?: pg.Pool };
/** Its own small pool. Every session is read-only, so the LMS cannot change another team's data. */
function pool(system: IntegrationSystem): pg.Pool {
  const connectionString = process.env.CAMPUS_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new IntegrationError(system, "The database address is not configured");
  if (!shared.__campusPool) {
    shared.__campusPool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000, options: "-c default_transaction_read_only=on -c statement_timeout=8000" });
    // Without a listener, a dropped idle connection would stop the server.
    shared.__campusPool.on("error", (e) => console.error("Common database connection lost:", e.message));
  }
  return shared.__campusPool;
}

/** Runs one query against the "campus" views and checks the shape of what comes back. */
export async function readCampus<T>(system: IntegrationSystem, schema: z.ZodType<T>, sql: string, params: unknown[] = []): Promise<T[]> {
  const connection = pool(system);
  let rows: unknown[];
  try {
    ({ rows } = await connection.query(sql, params));
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    console.error(`${system}: ${message}`);
    throw new IntegrationError(system, code === "42P01" || code === "42703" ? `A view is missing or different: ${message}` : "The common database did not answer");
  }
  const parsed = schema.array().safeParse(rows);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  console.error(`${system}: unexpected data at ${issue.path.join(".")}: ${issue.message}`);
  throw new IntegrationError(system, `The common database sent an unexpected value in ${String(issue.path[1] ?? "a row")}`);
}

/** Compares the views that exist with the contract. Returns one line for each problem. */
export async function checkViews(system: IntegrationSystem, views: View[] = CAMPUS_VIEWS): Promise<string[]> {
  let rows: { relation: string; column: string }[];
  try {
    ({ rows } = await pool(system).query(`select c.relname as relation, a.attname as "column" from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
      where n.nspname = 'campus' and a.attnum > 0 and not a.attisdropped and has_schema_privilege(n.oid, 'USAGE') and has_table_privilege(c.oid, 'SELECT')`));
  } catch (e) {
    throw e instanceof IntegrationError ? e : new IntegrationError(system, "The common database did not answer");
  }
  return views.flatMap((v) => {
    const found = new Set(rows.filter((r) => r.relation === v.name).map((r) => r.column));
    if (!found.size) return [`campus.${v.name} is missing, or the LMS may not read it`];
    return v.columns.filter((x) => !found.has(x.name)).map((x) => `campus.${v.name} has no column ${x.name}`);
  });
}

export async function databaseHealth(system: IntegrationSystem, owners: View["owner"][]): Promise<HealthReport> {
  const problems = await checkViews(system, CAMPUS_VIEWS.filter((v) => owners.includes(v.owner)));
  return { ok: !problems.length, checkedAt: nowIso(), message: problems.length ? `${problems[0]}${problems.length > 1 ? `, and ${problems.length - 1} more` : ""}` : "Connected. Every view is in place." };
}
