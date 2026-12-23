import "server-only";
import { readJson, writeJson } from "./json-file";
import { TABLE_NAMES, type Store, type Table, type Where } from "./types";

type Row = { id: string } & Record<string, unknown>;
type Database = Record<string, Row[]>;
const FILE = "lms.json";

export function matchesWhere(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    const value = row[key];
    if (cond === null || typeof cond !== "object") return value === cond;
    const c = cond as { in?: unknown[]; has?: unknown; gte?: string; lte?: string };
    if (c.in) return c.in.includes(value);
    if ("has" in c) return Array.isArray(value) && value.includes(c.has);
    return value != null && (c.gte === undefined || (value as string) >= c.gte) && (c.lte === undefined || (value as string) <= c.lte);
  });
}

/** JSON-file store for development and demos. Not for production: one process, no transactions. */
export function createFileStore(seed: () => Database): Store {
  const load = (): Database => {
    const existing = readJson<Database>(FILE);
    if (existing) return existing;
    const fresh = seed();
    writeJson(FILE, fresh);
    return fresh;
  };
  const change = <R,>(fn: (db: Database) => R): R => {
    const db = load();
    const result = fn(db);
    writeJson(FILE, db);
    return result;
  };
  const table = (name: string): Table<Row> => ({
    async find(where = {} as Where<Row>, { orderBy, desc, limit } = {}) {
      const rows = (load()[name] ?? []).filter((r) => matchesWhere(r, where));
      if (orderBy) rows.sort((a, b) => ((a[orderBy] as string) < (b[orderBy] as string) ? -1 : (a[orderBy] as string) > (b[orderBy] as string) ? 1 : 0) * (desc ? -1 : 1));
      return limit ? rows.slice(0, limit) : rows;
    },
    get: async (id) => (load()[name] ?? []).find((r) => r.id === id) ?? null,
    insert: async (...rows) => change((db) => {
      const list = (db[name] ??= []);
      if (rows.some((r) => list.some((x) => x.id === r.id))) throw new Error(`Duplicate id in ${name}`);
      list.push(...rows);
    }),
    update: async (id, patch) => change((db) => {
      const row = db[name]?.find((r) => r.id === id);
      if (!row) throw new Error(`No ${name} with id ${id}`);
      return Object.assign(row, patch);
    }),
    put: async (row) => change((db) => {
      const list = (db[name] ??= []);
      const at = list.findIndex((r) => r.id === row.id);
      if (at >= 0) list[at] = row; else list.push(row);
      return row;
    }),
    remove: async (id) => change((db) => { db[name] = (db[name] ?? []).filter((r) => r.id !== id); }),
  });
  return Object.fromEntries(TABLE_NAMES.map((n) => [n, table(n)])) as unknown as Store;
}
