import "server-only";
import { classKey, sessionAfter } from "@/lib/class-changes";
import { store, type ClassChange } from "@/lib/store";
import type { ClassSession, TimetableAdapter } from "./types";

const byTime = (a: ClassSession, b: ClassSession) => a.start.localeCompare(b.start) || a.classLabel.localeCompare(b.classLabel);

/**
 * Puts approved changes to single classes on top of the Timetable team's answer, so that dashboards,
 * attendance and CR marking all see the class as it really happens.
 */
export function withClassChanges(raw: TimetableAdapter): TimetableAdapter {
  async function apply(date: string, base: ClassSession[], concerns: (c: ClassChange) => boolean, wanted: (s: ClassSession) => boolean): Promise<ClassSession[]> {
    const [leaving, arriving] = await Promise.all([store.classChange.find({ status: "Approved", date }), store.classChange.find({ status: "Approved", newDate: date })]);
    const changes = [...new Map([...leaving, ...arriving].map((c) => [c.id, c])).values()].filter(concerns);
    if (!changes.length) return base;
    // A change counts only while the timetable still has the class it was made for.
    const days = new Map<string, Promise<ClassSession[]>>();
    const dayOf = (c: ClassChange) => {
      const id = `${c.classId} ${c.date}`;
      if (!days.has(id)) days.set(id, raw.getSessions({ scope: "class", id: c.classId }, c.date));
      return days.get(id)!;
    };
    const after = await Promise.all(changes.map(async (c) => {
      const original = (await dayOf(c)).find((s) => classKey(s) === classKey(c));
      return original ? sessionAfter(c, original) : null;
    }));
    const replaced = new Set(leaving.map(classKey));
    return [...base.filter((s) => !replaced.has(classKey(s))), ...after.filter((s): s is ClassSession => s?.date === date && wanted(s))].sort(byTime);
  }
  return {
    ...raw,
    getSessions: async (target, date) => {
      const mine = target.scope === "class";
      return apply(date, await raw.getSessions(target, date),
        (c) => (mine ? c.classId === target.id : c.facultyId === target.id || c.substituteId === target.id),
        (s) => (mine ? s.classId : s.facultyId) === target.id);
    },
    getDaySessions: async (date, departmentId) => apply(date, await raw.getDaySessions(date, departmentId), (c) => !departmentId || c.departmentId === departmentId, () => true),
    rescheduleDay: async (input) => {
      const { departmentId, sourceDate, targetDate } = input;
      const [leaving, arriving] = await Promise.all([store.classChange.find({ status: "Approved", departmentId, date: sourceDate }), store.classChange.find({ status: "Approved", departmentId, newDate: targetDate })]);
      if (leaving.length) throw new Error("Some classes of that day were already changed one by one. Undo those changes first, on the Class changes page.");
      if (arriving.length) throw new Error("A class was already moved to the new date. Pick another date.");
      return raw.rescheduleDay(input);
    },
  };
}
