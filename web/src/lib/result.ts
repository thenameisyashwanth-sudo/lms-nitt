import type { ZodError } from "zod";

export type ActionResult = { ok: true; message: string; /** Where to go next */ href?: string } | { ok: false; error: string };
export const ok = (message: string, href?: string): ActionResult => ({ ok: true, message, href });
export const fail = (error: unknown): ActionResult => ({ ok: false, error: typeof error === "string" ? error : error instanceof Error ? error.message : "That did not work. Try again." });
export const firstIssue = (e: ZodError): ActionResult => fail(e.issues[0]?.message ?? "Check the form and try again.");
