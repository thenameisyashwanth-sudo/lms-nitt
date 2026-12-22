import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/store/json-file", () => { let s: unknown; return { readJson: () => (s ? structuredClone(s) : undefined), writeJson: (_: string, v: unknown) => { s = v; } }; });
vi.stubEnv("DEMO_DATE", "2026-10-13T10:40");
import { mockCampus } from "../campus/mock";
import * as campusTypes from "../campus/types";
import { mockMis } from "../mis/mock";
import * as misTypes from "../mis/types";
import { mockTimetable } from "../timetable/mock";
import { sessionSchema, timetableSchema } from "../timetable/types";
import { FACULTY, OFFERINGS, STUDENTS, VERSIONS, scheduleFor } from "./world";

describe("mock institute", () => {
  it("has unique ids and real demo people", () => {
    expect(new Set(STUDENTS.map((s) => s.rollNo)).size).toBe(STUDENTS.length);
    expect(new Set(OFFERINGS.map((o) => o.id)).size).toBe(OFFERINGS.length);
    expect(new Set(FACULTY.map((f) => f.email)).size).toBe(FACULTY.length);
    for (const r of ["106124007", "106124012", "106123015", "206125004", "406124002"]) expect(STUDENTS.some((s) => s.rollNo === r), r).toBe(true);
  });

  it.each(VERSIONS.map((v) => v.id))("schedule %s has no clashes and places every hour", (id) => {
    const entries = scheduleFor(id);
    const keys = entries.flatMap((e) => [`${e.classId}|${e.day}|${e.slot}`, `${e.facultyId}|${e.day}|${e.slot}`]);
    expect(new Set(keys).size).toBe(keys.length);
    const semesterId = VERSIONS.find((v) => v.id === id)!.semesterId;
    expect(entries.length).toBe(OFFERINGS.filter((o) => o.semesterId === semesterId).reduce((n, o) => n + o.hours, 0));
  });

  it("matches the published contracts", async () => {
    const offering = "CSPC51-CSE-BTECH-2024-A";
    campusTypes.offeringDetailSchema.parse(await mockCampus.getOffering(offering));
    z.array(campusTypes.rosterEntrySchema).parse(await mockCampus.getRoster(offering));
    z.array(misTypes.markSchema).parse(await mockMis.getMarks("106124007"));
    misTypes.projectSchema.parse(await mockMis.getProject("206125004"));
    z.array(campusTypes.allotmentSchema).parse(await mockCampus.listAllotments({}));
    timetableSchema.parse(await mockTimetable.getTimetable({ scope: "class", id: "CSE-BTECH-2024-A" }));
  });
});

describe("rescheduling a working day", () => {
  const cls = { scope: "class", id: "CSE-BTECH-2024-A" } as const;
  const move = { departmentId: "CSE", reason: "Sudden holiday", by: "HOD" };

  it("moves every class and leaves the source day empty", async () => {
    const before = await mockTimetable.getSessions(cls, "2026-10-16");
    expect(before.length).toBeGreaterThan(0);
    await mockTimetable.rescheduleDay({ ...move, sourceDate: "2026-10-16", targetDate: "2026-10-18" });
    expect(await mockTimetable.getSessions(cls, "2026-10-16")).toEqual([]);
    const after = z.array(sessionSchema).parse(await mockTimetable.getSessions(cls, "2026-10-18"));
    expect(after.map((s) => [s.slot, s.code])).toEqual(before.map((s) => [s.slot, s.code]));
    expect(after[0].movedFrom).toBe("2026-10-16");
  });

  it("leaves other departments alone", async () => {
    expect((await mockTimetable.getSessions({ scope: "class", id: "ECE-BTECH-2024-A" }, "2026-10-16")).length).toBeGreaterThan(0);
  });

  it("rejects a target that already has classes, a weekend source, and a repeat", async () => {
    await expect(mockTimetable.rescheduleDay({ ...move, sourceDate: "2026-10-14", targetDate: "2026-10-15" })).rejects.toThrow(/already has classes/);
    await expect(mockTimetable.rescheduleDay({ ...move, sourceDate: "2026-10-24", targetDate: "2026-10-25" })).rejects.toThrow(/weekday/);
    await expect(mockTimetable.rescheduleDay({ ...move, sourceDate: "2026-10-16", targetDate: "2026-10-25" })).rejects.toThrow(/another reschedule/);
  });
});
