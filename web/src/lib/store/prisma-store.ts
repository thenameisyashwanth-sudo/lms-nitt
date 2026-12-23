import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { TABLE_NAMES, type Store, type Table } from "./types";

type Row = { id: string } & Record<string, unknown>;
interface Delegate {
  findMany(a: unknown): Promise<Row[]>; findUnique(a: unknown): Promise<Row | null>; createMany(a: unknown): Promise<unknown>;
  update(a: unknown): Promise<Row>; upsert(a: unknown): Promise<Row>; deleteMany(a: unknown): Promise<unknown>;
}

/** Instants are ISO strings in the app and timestamps in the database. */
const INSTANTS = new Set(["createdAt", "updatedAt", "uploadedAt", "enteredAt", "publishedAt", "readAt", "decidedAt", "at"]);
const toDb = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, INSTANTS.has(k) ? instant(v) : v]));
const instant = (v: unknown): unknown => (typeof v === "string" ? new Date(v) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, instant(x)])) : v);
const fromDb = <T,>(row: T): T => Object.fromEntries(Object.entries(row as object).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])) as T;

export function createPrismaStore(url: string): Store {
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const table = (name: string): Table<Row> => {
    const d = (client as unknown as Record<string, Delegate>)[name];
    return {
      find: async (where = {}, { orderBy, desc, limit } = {}) => (await d.findMany({ where: toDb(where), orderBy: orderBy ? { [orderBy]: desc ? "desc" : "asc" } : undefined, take: limit })).map(fromDb),
      get: async (id) => { const r = await d.findUnique({ where: { id } }); return r && fromDb(r); },
      insert: async (...rows) => { if (rows.length) await d.createMany({ data: rows.map(toDb) }); },
      update: async (id, patch) => fromDb(await d.update({ where: { id }, data: toDb(patch) })),
      put: async (row) => fromDb(await d.upsert({ where: { id: row.id }, create: toDb(row), update: toDb(row) })),
      remove: async (id) => { await d.deleteMany({ where: { id } }); },
    };
  };
  return Object.fromEntries(TABLE_NAMES.map((n) => [n, table(n)])) as unknown as Store;
}
