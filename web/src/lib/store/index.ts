import "server-only";
import { createFileStore } from "./file-store";
import { createPrismaStore } from "./prisma-store";
import { buildSeed } from "./seed";
import type { Store } from "./types";

/** Data for the modules the LMS owns. PostgreSQL when DATABASE_URL is set, JSON files otherwise (development only). */
function create(): Store {
  const url = process.env.DATABASE_URL;
  if (url) return createPrismaStore(url);
  if (process.env.NODE_ENV === "production") {
    return new Proxy({} as Store, { get() { throw new Error("DATABASE_URL is required in production"); } });
  }
  return createFileStore(buildSeed as never);
}

const shared = globalThis as unknown as { __lmsStore?: Store };
export const store: Store = shared.__lmsStore ?? create();
if (process.env.NODE_ENV !== "production") shared.__lmsStore = store;
export * from "./types";
