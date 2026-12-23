import "server-only";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { createHttpClient } from "../shared";
import * as s from "./types";

/** TODO(confirm): placeholder until the Timetable team publishes its API. Paths follow docs/INTEGRATION_CONTRACTS.md. */
export function createHttpTimetable(baseUrl?: string, apiKey?: string): s.TimetableAdapter {
  const req = createHttpClient("Timetable", baseUrl, apiKey);
  const id = encodeURIComponent;
  const base = (t: s.TimetableTarget) => `timetables/${t.scope}/${id(t.id)}`;
  return {
    health: async () => ({ ...(await req("health", z.object({ ok: z.boolean(), message: z.string() }))), checkedAt: nowIso() }),
    getSlots: () => req("slots", z.array(s.slotSchema)),
    getTimetable: (t, v) => req(`${base(t)}${v ? `?versionId=${id(v)}` : ""}`, s.timetableSchema.nullable()),
    listVersions: (t) => req(`${base(t)}/versions`, z.array(s.versionSchema)),
    getSessions: (t, date) => req(`${base(t)}/sessions?date=${id(date)}`, z.array(s.sessionSchema)),
    getDaySessions: (date, d) => req(`sessions?date=${id(date)}${d ? `&departmentId=${id(d)}` : ""}`, z.array(s.sessionSchema)),
    listRooms: () => req("rooms", z.array(z.string())),
    listWorkflows: (d) => req(`departments/${id(d)}/workflows`, z.array(s.workflowSchema)),
    actOnWorkflow: ({ classId, ...body }) => req(`workflows/${id(classId)}/actions`, s.workflowSchema, { method: "POST", body }),
    listReschedules: (d) => req(`departments/${id(d)}/reschedules`, z.array(s.rescheduleSchema)),
    previewReschedule: ({ departmentId, sourceDate }) => req(`departments/${id(departmentId)}/reschedules/preview?sourceDate=${id(sourceDate)}`, z.array(s.sessionSchema)),
    rescheduleDay: ({ departmentId, ...body }) => req(`departments/${id(departmentId)}/reschedules`, s.rescheduleSchema, { method: "POST", body }),
  };
}
