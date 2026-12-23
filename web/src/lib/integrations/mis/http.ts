import "server-only";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { createHttpClient } from "../shared";
import * as s from "./types";

/** Only used if MIS ever offers an API. Paths follow docs/INTEGRATION_CONTRACTS.md. */
export function createHttpMis(baseUrl?: string, apiKey?: string): s.MisAdapter {
  const req = createHttpClient("MIS", baseUrl, apiKey);
  const id = encodeURIComponent;
  return {
    health: async () => ({ ...(await req("health", z.object({ ok: z.boolean(), message: z.string() }))), checkedAt: nowIso() }),
    getMarks: (r) => req(`students/${id(r)}/marks`, z.array(s.markSchema)),
    getAttendance: (r) => req(`students/${id(r)}/attendance`, z.array(s.officialAttendanceSchema)),
    getClassAttendance: (c, threshold) => req(`classes/${id(c)}/attendance?threshold=${threshold}`, z.array(s.classAttendanceSchema)),
    getProject: (r) => req(`students/${id(r)}/project`, s.projectSchema.nullable()),
  };
}
