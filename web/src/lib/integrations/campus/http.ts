import "server-only";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { createHttpClient } from "../shared";
import * as s from "./types";

/** For a database team that offers an API instead of direct reading. Paths follow docs/INTEGRATION_CONTRACTS.md. */
export function createHttpCampus(baseUrl?: string, apiKey?: string): s.CampusAdapter {
  const req = createHttpClient("Common database", baseUrl, apiKey);
  const q = (params: Record<string, string | undefined>) => {
    const set = Object.entries(params).filter((e): e is [string, string] => !!e[1]);
    return set.length ? `?${new URLSearchParams(set)}` : "";
  };
  const id = encodeURIComponent;
  return {
    health: async () => ({ ...(await req("health", z.object({ ok: z.boolean(), message: z.string() }))), checkedAt: nowIso() }),
    listDepartments: () => req("departments", z.array(s.departmentSchema)),
    listSemesters: () => req("semesters", z.array(s.semesterSchema)),
    listClasses: (departmentId) => req(`classes${q({ departmentId })}`, z.array(s.classSchema)),
    listFaculty: (departmentId) => req(`faculty${q({ departmentId })}`, z.array(s.facultySchema)),
    getFaculty: (f) => req(`faculty/${id(f)}`, s.facultySchema.nullable()),
    listStudents: (f) => req(`students${q(f)}`, z.array(s.studentSchema)),
    getStudent: (r) => req(`students/${id(r)}`, s.studentSchema.nullable()),
    listOfferings: (f) => req(`offerings${q(f)}`, z.array(s.offeringSchema)),
    getOffering: (o) => req(`offerings/${id(o)}`, s.offeringDetailSchema.nullable()),
    getRoster: (o) => req(`offerings/${id(o)}/roster`, z.array(s.rosterEntrySchema)),
    getDoctoralCommittee: (r) => req(`students/${id(r)}/doctoral-committee`, s.committeeSchema.nullable()),
    listAllotments: (f) => req(`allotments${q(f)}`, z.array(s.allotmentSchema)),
    setAllotment: ({ rollNo, ...body }) => req(`allotments/${id(rollNo)}`, s.allotmentSchema, { method: "PUT", body }),
    listDepartmentStats: () => req("department-stats", z.array(s.departmentStatsSchema)),
    listAnnouncements: () => req("announcements", z.array(s.announcementSchema)),
  };
}
