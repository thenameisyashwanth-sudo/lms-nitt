import "server-only";
import { nowIso, today } from "@/lib/clock";
import { weekday } from "@/lib/dates";
import { CLASSES, CURRENT_SEMESTER, SLOTS, VERSIONS, classById, facultyById, isHoliday, mockState, scheduleFor, updateMockState, versionOn } from "../mock/world";
import type { ClassSession, TimetableAdapter, TimetableEntry, TimetableTarget, TimetableWorkflow } from "./types";

const matches = (t: TimetableTarget) => (e: TimetableEntry) => (t.scope === "class" ? e.classId === t.id : e.facultyId === t.id);
const byTime = (a: ClassSession, b: ClassSession) => a.slot - b.slot || a.classLabel.localeCompare(b.classLabel);

/** Classes on a date for entries passing `keep`, after holidays and moved days. */
function sessionsOn(date: string, keep: (e: TimetableEntry) => boolean): ClassSession[] {
  const day = weekday(date);
  const at = (e: TimetableEntry, movedFrom: string | null): ClassSession => ({ ...e, date, start: SLOTS[e.slot].start, end: SLOTS[e.slot].end, movedFrom });
  const deptOf = (e: TimetableEntry) => classById.get(e.classId)!.departmentId;
  const moves = mockState().reschedules;
  const version = versionOn(date);
  const regular = !version || day === 0 || day === 6 || isHoliday(date) ? [] : scheduleFor(version.id).filter((e) => e.day === day && keep(e) && !moves.some((m) => m.sourceDate === date && m.departmentId === deptOf(e))).map((e) => at(e, null));
  const moved = moves.filter((m) => m.targetDate === date).flatMap((m) => {
    const v = versionOn(m.sourceDate);
    return v ? scheduleFor(v.id).filter((e) => e.day === weekday(m.sourceDate) && deptOf(e) === m.departmentId && keep(e)).map((e) => at(e, m.sourceDate)) : [];
  });
  return [...regular, ...moved].sort(byTime);
}

const STATUSES: TimetableWorkflow["status"][] = ["Published", "Awaiting approval", "Published", "Approved", "Awaiting approval", "Published"];
function workflow(classId: string): TimetableWorkflow {
  const c = classById.get(classId)!;
  const i = CLASSES.filter((x) => x.departmentId === c.departmentId).indexOf(c);
  const saved = mockState().workflows[classId];
  return { classId, classLabel: c.label, departmentId: c.departmentId, revision: 2, ...(saved ?? { status: STATUSES[i % STATUSES.length], note: null, updatedOn: "2026-08-18" }) };
}

export const mockTimetable: TimetableAdapter = {
  health: async () => ({ ok: true, checkedAt: nowIso(), message: "Mock data, always available" }),
  getSlots: async () => SLOTS,
  getTimetable: async (target, versionId) => {
    const version = VERSIONS.find((v) => (versionId ? v.id === versionId : v.current));
    const title = target.scope === "class" ? classById.get(target.id)?.label : facultyById.get(target.id)?.name;
    if (!version || !title) return null;
    const entries = scheduleFor(version.id).filter(matches(target));
    return { title: target.scope === "class" && entries[0] ? entries[0].classLabel : title, version, slots: SLOTS, entries };
  },
  listVersions: async (target) => VERSIONS.filter((v) => scheduleFor(v.id).some(matches(target))),
  getSessions: async (target, date) => sessionsOn(date, matches(target)),
  getDaySessions: async (date, departmentId) => sessionsOn(date, (e) => !departmentId || classById.get(e.classId)!.departmentId === departmentId),
  listRooms: async () => [...new Set(scheduleFor(VERSIONS.find((v) => v.current)!.id).map((e) => e.room))].sort(),
  listWorkflows: async (dept) => CLASSES.filter((c) => c.departmentId === dept).map((c) => workflow(c.id)),
  actOnWorkflow: async ({ classId, action, note }) => {
    const current = workflow(classId);
    const allowed = { approve: ["Awaiting approval", "Changes requested"], "request-changes": ["Awaiting approval", "Approved"], publish: ["Approved"] }[action];
    if (!allowed.includes(current.status)) throw new Error(`This timetable is already ${current.status.toLowerCase()}`);
    const status = ({ approve: "Approved", "request-changes": "Changes requested", publish: "Published" } as const)[action];
    updateMockState((s) => { s.workflows[classId] = { status, note: note || null, updatedOn: today() }; });
    return workflow(classId);
  },
  listReschedules: async (dept) => mockState().reschedules.filter((r) => r.departmentId === dept).sort((a, b) => b.targetDate.localeCompare(a.targetDate)),
  previewReschedule: async ({ departmentId, sourceDate }) => {
    const version = versionOn(sourceDate);
    if (!version) return [];
    return scheduleFor(version.id).filter((e) => e.day === weekday(sourceDate) && classById.get(e.classId)!.departmentId === departmentId).map((e) => ({ ...e, date: sourceDate, start: SLOTS[e.slot].start, end: SLOTS[e.slot].end, movedFrom: null })).sort(byTime);
  },
  rescheduleDay: async ({ departmentId, sourceDate, targetDate, reason, by }) => {
    const day = weekday(sourceDate);
    const clash = mockState().reschedules.some((r) => r.departmentId === departmentId && (r.sourceDate === sourceDate || r.targetDate === targetDate));
    if (day === 0 || day === 6) throw new Error("Pick a weekday to move. Saturdays and Sundays have no timetable.");
    if (sourceDate === targetDate) throw new Error("The two dates are the same");
    if (targetDate > CURRENT_SEMESTER.endDate) throw new Error("The new date is after the last working day of the semester");
    if (clash) throw new Error("One of these dates is already part of another reschedule");
    if (sessionsOn(targetDate, (e) => classById.get(e.classId)!.departmentId === departmentId).length) throw new Error("The new date already has classes. Pick a weekend or a holiday.");
    const item = { id: `rs-${sourceDate}-${departmentId}`, departmentId, sourceDate, targetDate, reason, createdBy: by, createdAt: nowIso() };
    updateMockState((s) => { s.reschedules.push(item); });
    return item;
  },
};
