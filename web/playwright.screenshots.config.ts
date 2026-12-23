import base from "./playwright.config";

/** Retakes docs/screenshots at 1440px and 390px, on the same kind of throwaway server as the tests. */
export default { ...base, testDir: "tests/screenshots", timeout: 240_000 };
