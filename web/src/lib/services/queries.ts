import "server-only";
import { addDays } from "@/lib/dates";
import { hasRole, type Viewer } from "@/lib/session";
import { store, type Activity, type AttendanceDraft, type CrRecord } from "@/lib/store";

type P = Record<string, string | undefined>;
const range = (p: P) => (p.from || p.to ? { gte: p.from ?? "0000-01-01", lte: p.to ?? "9999-12-31" } : undefined);
const startOf = (d: string) => new Date(`${d}T00:00:00+05:30`).toISOString();

/** Activity, newest first. The scope is fixed by the caller and never read from the address. */
export async function filterActivity(v: Viewer, scope: "mine" | "department" | "all", p: P): Promise<Activity[]> {
  const rows = await store.activity.find({
    ...(scope === "mine" ? { userId: v.id } : scope === "department" ? { departmentId: v.departmentId ?? "none" } : {}),
    ...(p.module ? { module: p.module } : {}), ...(p.action ? { action: p.action } : {}), ...(p.role ? { role: p.role } : {}),
    ...(p.from || p.to ? { at: { gte: startOf(p.from ?? "2000-01-01"), lte: startOf(addDays(p.to ?? "2099-12-30", 1)) } } : {}),
  }, { orderBy: "at", desc: true, limit: 2000 });
  const q = p.user?.toLowerCase();
  return q ? rows.filter((a) => a.userName.toLowerCase().includes(q)) : rows;
}
export const ACTIVITY_MODULES = ["Account", "Academic calendar", "Attendance assistant", "Faculty attendance", "Guide allotment", "Learning materials", "Reports", "Settings", "Timetable", "Users and roles"];

export function filterDrafts(v: Viewer, p: P): Promise<AttendanceDraft[]> {
  return store.attendanceDraft.find({ facultyId: v.misId ?? "none", ...(p.course ? { courseCode: p.course } : {}), ...(p.status ? { status: p.status as AttendanceDraft["status"] } : {}), ...(range(p) ? { date: range(p) } : {}) }, { orderBy: "date", desc: true });
}

/** CR records: a faculty member's own classes, or the HOD's department. */
export async function filterCrRecords(v: Viewer, p: P): Promise<CrRecord[]> {
  const scope = hasRole(v, "FACULTY") ? { facultyId: v.misId ?? "none" } : hasRole(v, "HOD") ? { departmentId: v.departmentId ?? "none", ...(p.faculty ? { facultyId: p.faculty } : {}) } : { classId: v.crClassId ?? "none" };
  return store.crRecord.find({ ...scope, ...(p.course ? { courseCode: p.course } : {}), ...(p.status ? { status: p.status as CrRecord["status"] } : {}), ...(range(p) ? { date: range(p) } : {}) }, { orderBy: "id", desc: true }).then((r) => r.sort((a, b) => b.date.localeCompare(a.date) || a.slot - b.slot));
}
