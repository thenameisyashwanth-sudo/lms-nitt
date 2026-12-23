import "server-only";
import { randomUUID } from "node:crypto";
import { clash, classKey, weekOf } from "@/lib/class-changes";
import { nowIso, nowIst } from "@/lib/clock";
import { campus, timetable } from "@/lib/integrations";
import type { ClassSession, TimetableTarget } from "@/lib/integrations/timetable/types";
import { hasRole, type Viewer } from "@/lib/session";
import { store, type ChangeKind, type ClassChange } from "@/lib/store";
import { parseSessionKey } from "./attendance";
import { isHoliday } from "./calendar";

export interface ChangeInput { key: string; kind: ChangeKind; newDate?: string; newSlot?: number; newRoom?: string; substituteId?: string; reason: string }
export interface ChangeOptions {
  /** Hours of the chosen day, each with its free rooms, or why the class cannot be then */
  hours: { slot: number; start: string; end: string; busy: string | null; rooms: string[] }[];
  /** Free at the class's own time */
  rooms: string[];
  teachers: { id: string; name: string; departmentId: string }[];
}
/** A problem the person can fix. Its message is shown as it is. */
export class ChangeError extends Error {}

const over = (date: string, start: string) => { const now = nowIst(); return date < now.date || (date === now.date && start <= now.time); };

/** Classes on a date that this person may change: their own, or their department's in the Department view. */
export const changeableClasses = async (v: Viewer, date: string): Promise<ClassSession[]> =>
  hasRole(v, "HOD") ? (v.departmentId ? timetable.getDaySessions(date, v.departmentId) : []) : v.misId ? timetable.getSessions({ scope: "faculty", id: v.misId }, date) : [];
/** Why a class can no longer be changed. Null when it can. */
export const lockedReason = (s: ClassSession): string | null => (s.change ? "Already changed" : over(s.date, s.start) ? "Already started" : null);

async function findClass(v: Viewer, key: string): Promise<ClassSession> {
  const k = parseSessionKey(key);
  const s = k && (await changeableClasses(v, k.date)).find((x) => classKey(x) === key);
  if (!s) throw new ChangeError("This class is not on the timetable any more. Reload the page.");
  const locked = lockedReason(s);
  if (locked) throw new ChangeError(`${locked}, so it cannot be changed`);
  return s;
}
const othersOn = async (date: string, key: string) => (await timetable.getDaySessions(date)).filter((s) => classKey(s) !== key);

async function checkDate(s: ClassSession, date: string): Promise<void> {
  const week = weekOf(s.date);
  // TODO(confirm): a class can move only within its own week, as in the first version of the LMS.
  if (date < week.from || date > week.to) throw new ChangeError("Choose a day in the same week");
  if (date < nowIst().date) throw new ChangeError("That day is over. Choose a later one.");
  if (await isHoliday(date)) throw new ChangeError("That day is a holiday. Choose another one.");
}

export async function changeOptions(v: Viewer, key: string, newDate: string): Promise<ChangeOptions> {
  const s = await findClass(v, key);
  await checkDate(s, newDate);
  const [slots, allRooms, faculty, there, here] = await Promise.all([timetable.getSlots(), timetable.listRooms(), campus.listFaculty(), othersOn(newDate, key), othersOn(s.date, key)]);
  // The class's own room comes first, so it stays the default.
  const rooms = [s.room, ...allRooms.filter((r) => r !== s.room)];
  return {
    hours: slots.map(({ index, start, end }) => {
      const at = { ...s, date: newDate, slot: index, start, end };
      const same = newDate === s.date && index === s.slot;
      const busy = same ? "This is its time now" : over(newDate, start) ? "Already over" : clash({ ...at, room: "" }, there);
      const free = busy ? [] : rooms.filter((room) => !clash({ ...at, room }, there));
      return { slot: index, start, end, busy: busy ?? (free.length ? null : "No room is free"), rooms: free };
    }),
    rooms: allRooms.filter((room) => room !== s.room && !clash({ ...s, room, classId: "", facultyId: "" }, here)),
    teachers: faculty.filter((f) => f.id !== s.facultyId && !clash({ ...s, facultyId: f.id, classId: "", room: "" }, here)).map(({ id, name, departmentId }) => ({ id, name, departmentId })),
  };
}

type Outcome = Pick<ClassChange, "newDate" | "newSlot" | "newStart" | "newEnd" | "newRoom" | "substituteId" | "substituteName">;
const NOTHING: Outcome = { newDate: null, newSlot: null, newStart: null, newEnd: null, newRoom: null, substituteId: null, substituteName: null };

/** Checks the wish against everything else that happens then. Throws a ChangeError when it does not fit. */
async function work(s: ClassSession, want: Pick<ChangeInput, "kind"> & { [K in "newDate" | "newSlot" | "newRoom" | "substituteId"]?: ChangeInput[K] | null }): Promise<Outcome> {
  const key = classKey(s);
  const stop = (problem: string | null) => { if (problem) throw new ChangeError(problem); };
  if (want.kind === "Cancelled") return NOTHING;
  if (want.kind === "Moved") {
    if (!want.newDate || want.newSlot === null || want.newSlot === undefined) throw new ChangeError("Choose the new day and time");
    await checkDate(s, want.newDate);
    const hour = (await timetable.getSlots()).find((x) => x.index === want.newSlot);
    if (!hour) throw new ChangeError("Choose one of the class hours");
    if (want.newDate === s.date && hour.index === s.slot) throw new ChangeError("The class is already at that time");
    if (over(want.newDate, hour.start)) throw new ChangeError("That time is over. Choose a later one.");
    const room = want.newRoom || s.room;
    if (room !== s.room && !(await timetable.listRooms()).includes(room)) throw new ChangeError("Choose a room from the list");
    stop(clash({ ...s, date: want.newDate, slot: hour.index, start: hour.start, end: hour.end, room }, await othersOn(want.newDate, key)));
    return { ...NOTHING, newDate: want.newDate, newSlot: hour.index, newStart: hour.start, newEnd: hour.end, newRoom: room };
  }
  const others = await othersOn(s.date, key);
  if (want.kind === "Room changed") {
    if (!want.newRoom || !(await timetable.listRooms()).includes(want.newRoom)) throw new ChangeError("Choose a room from the list");
    if (want.newRoom === s.room) throw new ChangeError("The class is already in that room");
    stop(clash({ ...s, room: want.newRoom, classId: "", facultyId: "" }, others));
    return { ...NOTHING, newRoom: want.newRoom };
  }
  const teacher = want.substituteId ? await campus.getFaculty(want.substituteId) : null;
  if (!teacher) throw new ChangeError("Choose who teaches the class");
  if (teacher.id === s.facultyId) throw new ChangeError("Choose someone other than the usual teacher");
  stop(clash({ ...s, facultyId: teacher.id, classId: "", room: "" }, others));
  return { ...NOTHING, substituteId: teacher.id, substituteName: teacher.name };
}

/** Saves a request from faculty, or a finished change when the HOD makes it. */
export async function saveChange(v: Viewer, input: ChangeInput): Promise<ClassChange> {
  const s = await findClass(v, input.key);
  const outcome = await work(s, input);
  const [open] = await store.classChange.find({ activeKey: input.key });
  if (open) throw new ChangeError(open.status === "Requested" ? `${open.requestedByName} already asked for a change to this class. Settle that request first.` : "This class was already changed");
  const departmentId = hasRole(v, "HOD") ? v.departmentId! : (await campus.listClasses()).find((c) => c.id === s.classId)?.departmentId ?? v.departmentId ?? "";
  const direct = hasRole(v, "HOD"), now = nowIso();
  const change: ClassChange = {
    id: randomUUID(), departmentId, offeringId: s.offeringId, courseCode: s.code, courseName: s.name, classId: s.classId, classLabel: s.classLabel,
    date: s.date, slot: s.slot, startTime: s.start, endTime: s.end, room: s.room, facultyId: s.facultyId, facultyName: s.facultyName,
    kind: input.kind, ...outcome, reason: input.reason, status: direct ? "Approved" : "Requested", activeKey: input.key,
    requestedById: v.id, requestedByName: v.name, note: null, decidedByName: direct ? v.name : null, createdAt: now, decidedAt: direct ? now : null,
  };
  try { await store.classChange.insert(change); } catch { throw new ChangeError("Someone changed this class a moment ago. Reload the page."); }
  return change;
}

/** Null when a waiting request still fits. Otherwise what is in the way now. */
export async function problemWith(v: Viewer, c: ClassChange): Promise<string | null> {
  try { await work(await findClass(v, classKey(c)), c); return null; } catch (e) { if (e instanceof ChangeError) return e.message; throw e; }
}

/** Null when an approved change can be undone, which means the old time, room and teacher are still free. */
export async function problemWithUndo(c: ClassChange): Promise<string | null> {
  if (over(c.date, c.startTime) || (c.newDate && c.newStart && over(c.newDate, c.newStart))) return "This class has already started";
  const now = c.newDate !== null && c.newSlot !== null ? classKey({ offeringId: c.offeringId, date: c.newDate, slot: c.newSlot }) : classKey(c);
  // Only another changed class can be in the way. The weekly timetable itself is always right.
  const problem = clash({ date: c.date, slot: c.slot, start: c.startTime, end: c.endTime, room: c.room, classId: c.classId, facultyId: c.facultyId }, (await othersOn(c.date, now)).filter((s) => s.change));
  return problem && `It cannot go back. ${problem}.`;
}

/** Approved changes from today on that concern one timetable, soonest first. */
export async function upcomingChanges(target: TimetableTarget, from: string): Promise<ClassChange[]> {
  const rows = target.scope === "class"
    ? await store.classChange.find({ status: "Approved", classId: target.id })
    : (await Promise.all([store.classChange.find({ status: "Approved", facultyId: target.id }), store.classChange.find({ status: "Approved", substituteId: target.id })])).flat();
  return rows.filter((c) => c.date >= from || (c.newDate ?? "") >= from).sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
}
