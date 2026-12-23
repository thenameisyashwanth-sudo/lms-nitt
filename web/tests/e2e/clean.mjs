// Runs before the test server starts, so every run begins from the seed data.
import { rmSync } from "node:fs";
rmSync("test-results/data", { recursive: true, force: true });
