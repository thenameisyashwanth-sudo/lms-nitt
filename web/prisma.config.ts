import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  // `prisma generate` needs no database, so a missing address is only an error for db commands.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
