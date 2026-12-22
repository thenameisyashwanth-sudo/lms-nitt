import type { ZodError } from "zod";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };
export const ok = (message: string): ActionResult => ({ ok: true, message });
export const fail = (error: unknown): ActionResult => ({ ok: false, error: typeof error === "string" ? error : error instanceof Error ? error.message : "That did not work. Try again." });
export const firstIssue = (e: ZodError): ActionResult => fail(e.issues[0]?.message ?? "Check the form and try again.");
