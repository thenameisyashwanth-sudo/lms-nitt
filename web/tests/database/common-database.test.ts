import { afterAll, describe, expect, it, vi } from "vitest";
import type { Endpoint } from "../contract/endpoints";

/** Runs only with TEST_DATABASE_URL set to a freshly filled demo database (see README). The last tests write to it. */
const url = process.env.TEST_DATABASE_URL;
vi.mock("@/lib/store/json-file", () => { let s: unknown; return { readJson: () => (s ? structuredClone(s) : undefined), writeJson: (_: string, v: unknown) => { s = structuredClone(v); } }; });

describe.skipIf(!url)("the common database", async () => {
  if (!url) return;
  vi.stubEnv("DATABASE_URL", url);
  vi.stubEnv("DEMO_DATE", "2026-10-15T10:40");
  const { CAMPUS, TIMETABLE } = await import("../contract/endpoints");
  const { mockCampus } = await import("@/lib/integrations/campus/mock");
  const { mockTimetable } = await import("@/lib/integrations/timetable/mock");
  const campus = (await import("@/lib/integrations/campus/database")).createDatabaseCampus();
  const timetable = (await import("@/lib/integrations/timetable/database")).createDatabaseTimetable();
  const phd = (await import("@/lib/integrations/phd/database")).createDatabasePhd();
  const { checkViews, readCampus } = await import("@/lib/integrations/database");
  const { store } = await import("@/lib/store");
  afterAll(async () => {
    await store.reschedule.remove("rs-2026-10-23-CSE");
    await store.timetableDecision.remove("CSE-BTECH-2024-A");
  });

  // Lists are compared without their order; the course log is ours, not the campus's.
  const norm = (x: unknown): unknown => Array.isArray(x) ? x.map(norm).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== "courseLog").sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, norm(v)])) : x;
  const reads = <A,>(rows: Endpoint<A>[]) => rows.filter((r) => r.http.startsWith("GET")).map((r) => [r.method, r] as const);

  it("has every agreed view", async () => { expect(await checkViews("Common database")).toEqual([]); });
  it.each(reads(CAMPUS))("campus %s gives the same answer as the demo data", async (_, r) => { expect(norm(await r.call(campus))).toEqual(norm(await r.call(mockCampus))); });
  it.each(reads(TIMETABLE))("timetable %s gives the same answer as the demo data", async (_, r) => { expect(norm(await r.call(timetable))).toEqual(norm(await r.call(mockTimetable))); });
  it.each(["2026-10-01", "2026-10-02", "2026-10-10", "2026-10-17", "2026-08-05", "2025-09-10"])("classes on %s match, with holidays and moved days", async (date) => {
    for (const t of [{ scope: "class", id: "CSE-BTECH-2024-A" }, { scope: "faculty", id: "CSE-F02" }] as const) expect(norm(await timetable.getSessions(t, date))).toEqual(norm(await mockTimetable.getSessions(t, date)));
  });
  it("answers null or nothing for people who do not exist", async () => {
    expect(await campus.getStudent("nobody")).toBeNull();
    expect(await campus.getOffering("nothing")).toBeNull();
    expect(await campus.listOfferings({ rollNo: "nobody" })).toEqual([]);
    expect(await timetable.getTimetable({ scope: "class", id: "nothing" })).toBeNull();
  });
  it("treats input as data, not SQL", async () => { expect(await campus.listFaculty("CSE' or '1'='1")).toEqual([]); });
  it("shows PhD milestones", async () => { expect(await phd.getWorkspace("406124002")).toMatchObject({ mode: "data", milestones: expect.arrayContaining([expect.objectContaining({ name: "Coursework", status: "Completed" })]) }); });
  it("cannot write to the campus tables", async () => {
    const { z } = await import("zod");
    await expect(readCampus("Common database", z.any(), "update campus.students set name = 'x' returning *")).rejects.toThrow();
    expect((await campus.getStudent("106124007"))?.name).toBe("Ananya Krishnan");
  });
  it("saves a guide allotment in the lms tables", async () => {
    await campus.setAllotment({ rollNo: "406124002", guideId: "CSE-F02", by: "Dean" });
    expect(await store.guideAllotment.get("406124002")).toMatchObject({ guideId: "CSE-F02", allottedBy: "Dean" });
    expect((await campus.listAllotments({ guideId: "CSE-F02" })).map((a) => a.rollNo)).toContain("406124002");
  });
  it("moves a working day, once", async () => {
    const move = { departmentId: "CSE", sourceDate: "2026-10-23", targetDate: "2026-10-25", reason: "Sudden holiday", by: "HOD" }, cls = { scope: "class", id: "CSE-BTECH-2024-A" } as const;
    const before = await timetable.getSessions(cls, move.sourceDate);
    expect(before.length).toBeGreaterThan(0);
    await timetable.rescheduleDay(move);
    expect(await timetable.getSessions(cls, move.sourceDate)).toEqual([]);
    expect((await timetable.getSessions(cls, move.targetDate)).map((s) => s.movedFrom)).toEqual(before.map(() => move.sourceDate));
    await expect(timetable.rescheduleDay(move)).rejects.toThrow(/already part/);
  });
  it("keeps one change per class, and the class follows it", async () => {
    const { withClassChanges } = await import("@/lib/integrations/timetable/changes");
    const cls = { scope: "class", id: "CSE-BTECH-2024-A" } as const, date = "2026-10-21", live = withClassChanges(timetable);
    const [s] = await timetable.getSessions(cls, date);
    const key = `${s.offeringId}_${s.date}_${s.slot}`;
    const row = {
      id: "test-change", departmentId: "CSE", offeringId: s.offeringId, courseCode: s.code, courseName: s.name, classId: s.classId, classLabel: s.classLabel, date, slot: s.slot, startTime: s.start, endTime: s.end, room: s.room, facultyId: s.facultyId, facultyName: s.facultyName,
      kind: "Room changed" as const, newDate: null, newSlot: null, newStart: null, newEnd: null, newRoom: "Test room", substituteId: null, substituteName: null, reason: "Test", status: "Approved" as const, activeKey: key, requestedById: "u", requestedByName: "HOD", note: null, decidedByName: "HOD", createdAt: "2026-10-15T05:00:00.000Z", decidedAt: "2026-10-15T05:00:00.000Z",
    };
    await store.classChange.insert(row);
    try {
      expect(await store.classChange.get(row.id)).toEqual(row);
      expect((await live.getSessions(cls, date))[0]).toMatchObject({ code: s.code, room: "Test room", change: { kind: "Room changed" } });
      expect((await live.getDaySessions(date, "ECE")).some((x) => x.change)).toBe(false);
      await expect(store.classChange.insert({ ...row, id: "second" })).rejects.toThrow();
      await store.classChange.update(row.id, { status: "Withdrawn", activeKey: null });
      expect((await live.getSessions(cls, date))[0].room).toBe(s.room);
    } finally { await store.classChange.remove(row.id); await store.classChange.remove("second"); }
  });
  it("keeps an uploaded calendar, and its holidays stop classes only once it is published", async () => {
    const cls = { scope: "class", id: "CSE-BTECH-2024-A" } as const, date = "2026-10-15", id = "test-sheet";
    const days = [{ date, workingDay: null, title: "Test holiday", type: "Holiday" as const }];
    await store.calendarSheet.insert({ id, programmes: "B.Tech.", session: "July 2026", status: "Draft", days, fileName: "a.pdf", size: 1, storageKey: "k", uploadedByName: "Dean", createdAt: "2026-10-15T05:00:00.000Z", publishedAt: null });
    try {
      expect(await store.calendarSheet.get(id)).toMatchObject({ days, publishedAt: null });
      expect((await timetable.getSessions(cls, date)).length).toBeGreaterThan(0);
      await store.calendarSheet.update(id, { status: "Published", publishedAt: "2026-10-15T06:00:00.000Z" });
      expect(await timetable.getSessions(cls, date)).toEqual([]);
    } finally { await store.calendarSheet.remove(id); }
  });
  it("approves, then publishes, and keeps the decision", async () => {
    const classId = "CSE-BTECH-2024-A", by = "HOD";
    await expect(timetable.actOnWorkflow({ classId, action: "publish", by })).rejects.toThrow(/already awaiting approval/);
    await timetable.actOnWorkflow({ classId, action: "approve", by });
    await timetable.actOnWorkflow({ classId, action: "publish", by });
    expect((await timetable.listWorkflows("CSE")).find((w) => w.classId === classId)?.status).toBe("Published");
  });
});
