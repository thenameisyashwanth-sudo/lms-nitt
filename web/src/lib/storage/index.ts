import "server-only";
import { mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Where uploaded files live. Replace the local version with S3 or institute storage without touching callers. */
export interface StorageAdapter {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
}

const root = path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.STORAGE_DIR ?? ".data/uploads");
function resolveKey(key: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error("Invalid storage key");
  return path.join(root, key);
}
export function putLocalSync(key: string, data: Uint8Array): void {
  mkdirSync(root, { recursive: true });
  writeFileSync(resolveKey(key), data);
}

export const storage: StorageAdapter = {
  put: async (key, data) => putLocalSync(key, data),
  get: async (key) => {
    try {
      return await readFile(resolveKey(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  },
};
