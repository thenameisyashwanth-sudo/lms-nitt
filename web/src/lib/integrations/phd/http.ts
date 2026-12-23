import "server-only";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { createHttpClient } from "../shared";
import { phdWorkspaceSchema, type PhdAdapter } from "./types";

/** TODO(confirm): placeholder until the PhD team confirms page mode and the sign-on handover. */
export function createHttpPhd(baseUrl?: string, apiKey?: string): PhdAdapter {
  const req = createHttpClient("PhD system", baseUrl, apiKey);
  return {
    health: async () => ({ ...(await req("health", z.object({ ok: z.boolean(), message: z.string() }))), checkedAt: nowIso() }),
    getWorkspace: (rollNo) => req("workspace-sessions", phdWorkspaceSchema, { method: "POST", body: { rollNo } }),
    notifyGuideChange: async (input) => { await req("guide-changes", z.object({ ok: z.boolean() }), { method: "POST", body: input }); },
  };
}
