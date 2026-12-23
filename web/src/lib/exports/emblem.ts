import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

/** The institute emblem for downloads, read from the same file the screens use. */
export const emblem = () => readFileSync(path.join(process.cwd(), "public", "brand", "nitt-logo.png"));
