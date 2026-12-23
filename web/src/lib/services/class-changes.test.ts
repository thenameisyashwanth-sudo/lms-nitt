import { beforeEach, describe, expect, it, vi } from "vitest";
const files = vi.hoisted(() => ({ all: {} as Record<string, unknown> }));
vi.mock("@/lib/store/json-file", () => ({ DATA_DIR: ".", readJson: (n: string) => (files.all[n] ? structuredClone(files.all[n]) : undefined), writeJson: (n: string, v: unknown) => { files.all[n] = structuredClone(v); } }));
vi.mock("@/lib/storage", () => ({ putLocalSync: () => {} }));
vi.mock("@/lib/session", () => ({ hasRole: (v: { active_roles: string[] }, r: string) => v.active_roles.includes(r) }));
vi.stubEnv("DEMO_DATE", "2026-10-15T10:40");
vi.stubEnv("DATABASE_URL", "");
import { classKey, clash, weekOf } from "@/lib/class-changes";
import { timetable } from "@/lib/integrations";
import type { ClassSession } from "@/lib/integrations/timetable/types";
import type { Viewer } from "@/lib/session";
import { store } from "@/lib/store";
import { changeOptions, problemWith, problemWithUndo, saveChange } from "./class-changes";

const faculty = { id: "u-CSE-F02", name: "Dr. Meena Raghavan", misId: "CSE-F02", departmentId: "CSE", active_roles: ["FACULTY"] } as unknown as Viewer;
const hod = { id: "u-CSE-F01", name: "Dr. S. Venkatesh", misId: "CSE-F01", departmentId: "CSE", active_roles: ["HOD"] } as unknown as Viewer;
const TOMORROW = "2026-10-16";
const mine = () => timetable.getSessions({ scope: "faculty", id: "CSE-F02" }, TOMORROW);
const reason = "Conference";
beforeEach(async () => { files.all = {}; for (const c of await store.classChange.find()) await store.classChange.remove(c.id); });

describe("clashes and weeks", () => {
  const s = { offeringId: "A", code: "A", date: TOMORROW, slot: 1, start: "09:20", end: "10:10", classId: "c1", facultyId: "f1", facultyName: "F", room: "r1" } as ClassSession;
  it("finds a class, a teacher or a room that is taken, and ignores other times", () => {
    expect(clash({ ...s, facultyId: "f2", room: "r2" }, [s])).toMatch(/This class already has A/);
    expect(clash({ ...s, classId: "c2", room: "r2" }, [s])).toMatch(/already teaches/);
    expect(clash({ ...s, classId: "c2", facultyId: "f2" }, [s])).toMatch(/r1 is already used/);
    expect(clash({ ...s, classId: "c2", facultyId: "f2", room: "r2" }, [s])).toBeNull();
    expect(clash({ ...s, start: "10:10", end: "11:00" }, [s])).toBeNull();
    expect(clash({ ...s, start: "10:00", end: "10:50" }, [s])).not.toBeNull();
  });
  it("counts Monday to Sunday as one week", () => {
    expect(weekOf("2026-10-15")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
    expect(weekOf("2026-10-18")).toEqual({ from: "2026-10-12", to: "2026-10-18" });
  });
});

describe("changing one class", () => {
  it("a request changes nothing until it is approved", async () => {
    const [s] = await mine();
    const c = await saveChange(faculty, { key: classKey(s), kind: "Cancelled", reason });
    expect(c).toMatchObject({ status: "Requested", departmentId: "CSE" });
    expect((await mine()).map(classKey)).toContain(classKey(s));
    await store.classChange.update(c.id, { status: "Approved" });
    expect((await mine()).map(classKey)).not.toContain(classKey(s));
    expect((await timetable.getSessions({ scope: "class", id: s.classId }, TOMORROW)).map(classKey)).not.toContain(classKey(s));
  });

  it("a substitute gets the class, and the usual teacher does not", async () => {
    const [s] = await mine();
    const { teachers } = await changeOptions(hod, classKey(s), TOMORROW);
    const sub = teachers.find((t) => t.departmentId === "CSE")!;
    await saveChange(hod, { key: classKey(s), kind: "Substitute", substituteId: sub.id, reason });
    const theirs = await timetable.getSessions({ scope: "faculty", id: sub.id }, TOMORROW);
    expect(theirs.find((x) => classKey(x) === classKey(s))).toMatchObject({ facultyId: sub.id, facultyName: sub.name, change: { kind: "Substitute" } });
    expect((await mine()).map(classKey)).not.toContain(classKey(s));
  });

  it("offers only what is really free, moves the class, and can put it back", async () => {
    const [s] = await mine();
    const day = "2026-10-17";
    const { hours } = await changeOptions(hod, classKey(s), day);
    const free = hours.find((h) => !h.busy)!;
    const c = await saveChange(hod, { key: classKey(s), kind: "Moved", newDate: day, newSlot: free.slot, newRoom: free.rooms[0], reason });
    expect((await mine()).map(classKey)).not.toContain(classKey(s));
    expect(await timetable.getSessions({ scope: "class", id: s.classId }, day)).toMatchObject([{ code: s.code, start: free.start, room: free.rooms[0], change: { kind: "Moved" } }]);
    // The same hour, room and class are taken now.
    const other = (await timetable.getSessions({ scope: "class", id: s.classId }, TOMORROW))[0];
    await expect(saveChange(hod, { key: classKey(other), kind: "Moved", newDate: day, newSlot: free.slot, newRoom: free.rooms[0], reason })).rejects.toThrow(/already has/);
    await expect(timetable.rescheduleDay({ departmentId: "CSE", sourceDate: "2026-10-23", targetDate: day, reason, by: "HOD" })).rejects.toThrow(/already moved/);
    await expect(timetable.rescheduleDay({ departmentId: "CSE", sourceDate: TOMORROW, targetDate: "2026-10-18", reason, by: "HOD" })).rejects.toThrow(/changed one by one/);
    expect(await problemWithUndo(c)).toBeNull();
  });

  it("cannot be undone once something else took the old time", async () => {
    const [s] = await mine();
    const c = await saveChange(hod, { key: classKey(s), kind: "Cancelled", reason });
    const other = (await timetable.getSessions({ scope: "class", id: s.classId }, TOMORROW))[0];
    await saveChange(hod, { key: classKey(other), kind: "Moved", newDate: TOMORROW, newSlot: s.slot, newRoom: (await changeOptions(hod, classKey(other), TOMORROW)).hours[s.slot].rooms[0], reason });
    expect(await problemWithUndo(c)).toMatch(/cannot go back/);
  });

  it("notices when a waiting request no longer fits", async () => {
    const [s] = await mine();
    const { teachers } = await changeOptions(faculty, classKey(s), TOMORROW);
    const request = await saveChange(faculty, { key: classKey(s), kind: "Substitute", substituteId: teachers[0].id, reason });
    expect(await problemWith(hod, request)).toBeNull();
    const busy = (await timetable.getDaySessions(TOMORROW)).find((x) => x.start === s.start && classKey(x) !== classKey(s))!;
    expect(await problemWith(hod, { ...request, substituteId: busy.facultyId })).toMatch(/already teaches/);
  });

  it("refuses someone else’s class, a started class, another week, a holiday and a second change", async () => {
    const [s] = await mine();
    const key = classKey(s);
    const other = (await timetable.getDaySessions(TOMORROW, "ECE"))[0];
    await expect(saveChange(faculty, { key: classKey(other), kind: "Cancelled", reason })).rejects.toThrow(/not on the timetable/);
    await expect(saveChange(hod, { key: classKey(other), kind: "Cancelled", reason })).rejects.toThrow(/not on the timetable/);
    const started = (await timetable.getDaySessions("2026-10-15", "CSE")).find((x) => x.start <= "10:40")!;
    await expect(saveChange(hod, { key: classKey(started), kind: "Cancelled", reason })).rejects.toThrow(/Already started/);
    await expect(changeOptions(hod, key, "2026-10-19")).rejects.toThrow(/same week/);
    await expect(changeOptions(hod, key, "2026-10-14")).rejects.toThrow(/is over/);
    await store.calendarSheet.insert({ id: "x", programmes: "B.Tech.", session: "", status: "Published", days: [{ date: "2026-10-17", workingDay: null, title: "Test", type: "Holiday" }], fileName: "", size: 0, storageKey: "", uploadedByName: "", createdAt: "", publishedAt: "" });
    await expect(changeOptions(hod, key, "2026-10-17")).rejects.toThrow(/holiday/);
    await saveChange(faculty, { key, kind: "Cancelled", reason });
    await expect(saveChange(hod, { key, kind: "Cancelled", reason })).rejects.toThrow(/already asked for a change/);
  });
});
