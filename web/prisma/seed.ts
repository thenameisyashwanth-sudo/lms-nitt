import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });

/** Loads the fictional demo data into an EMPTY PostgreSQL database. It never overwrites existing users. */
async function main() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL first. The JSON file store seeds itself.");
  const { store, TABLE_NAMES } = await import("../src/lib/store");
  const { buildSeed } = await import("../src/lib/store/seed");
  if ((await store.user.find({}, { limit: 1 })).length) throw new Error("This database already has users, so nothing was changed.");
  const seed = buildSeed();
  for (const name of TABLE_NAMES) await store[name].insert(...(seed[name] as never[]));
  console.log("Demo data loaded.");
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
