import { addDays, fmtLongDate, weekday } from "./dates";
import type { ClassSession } from "./integrations/timetable/types";
import type { ClassChange } from "./store/types";

/** The rules for changing one class on one date. No data access here, so they are easy to test. */
type Place = Pick<ClassSession, "date" | "slot" | "start" | "end" | "room" | "classId" | "facultyId">;

/** The same text as an attendance draft's id. */
export const classKey = (s: { offeringId: string; date: string; slot: number }) => `${s.offeringId}_${s.date}_${s.slot}`;

/** Monday to Sunday of the week a date is in. */
export function weekOf(date: string): { from: string; to: string } {
  const from = addDays(date, -((weekday(date) + 6) % 7));
  return { from, to: addDays(from, 6) };
}

/** The class as it really happens, or null when it is cancelled. */
export function sessionAfter(c: ClassChange, s: ClassSession): ClassSession | null {
  if (c.kind === "Cancelled") return null;
  const change = (note: string) => ({ id: c.id, kind: c.kind, note });
  if (c.kind === "Moved" && c.newDate && c.newSlot !== null && c.newStart && c.newEnd) {
    return { ...s, date: c.newDate, day: weekday(c.newDate), slot: c.newSlot, start: c.newStart, end: c.newEnd, room: c.newRoom ?? s.room, change: change(`Moved from ${fmtLongDate(c.date)}, ${c.startTime}`) };
  }
  if (c.kind === "Substitute" && c.substituteId) return { ...s, facultyId: c.substituteId, facultyName: c.substituteName ?? "", change: change(`In place of ${c.facultyName}`) };
  return { ...s, room: c.newRoom ?? s.room, change: change(`Room changed from ${c.room}`) };
}

/** What is already happening at that time, in one sentence. Null when the time is free. */
export function clash(wanted: Place, others: ClassSession[]): string | null {
  for (const o of others) {
    if (o.date !== wanted.date || o.start >= wanted.end || o.end <= wanted.start) continue;
    if (o.classId === wanted.classId) return `This class already has ${o.code} at ${o.start}`;
    if (o.facultyId === wanted.facultyId) return `${o.facultyName} already teaches ${o.code} at ${o.start}`;
    if (o.room === wanted.room) return `${o.room} is already used for ${o.code} at ${o.start}`;
  }
  return null;
}

/** The change in one line, for lists and notifications. */
export function describeChange(c: ClassChange): string {
  switch (c.kind) {
    case "Cancelled": return "Cancelled";
    case "Moved": return `Moves to ${fmtLongDate(c.newDate ?? c.date)}, ${c.newStart}, ${c.newRoom ?? c.room}`;
    case "Room changed": return `In ${c.newRoom} instead of ${c.room}`;
    case "Substitute": return `${c.substituteName} teaches instead of ${c.facultyName}`;
  }
}
export const classOf = (c: ClassChange) => `${c.courseCode} on ${fmtLongDate(c.date)}, ${c.startTime}`;
