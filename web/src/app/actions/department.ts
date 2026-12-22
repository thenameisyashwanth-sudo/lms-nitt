"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { today } from "@/lib/clock";
import { fmtDate, isIsoDate } from "@/lib/dates";
import { campus, phd, timetable } from "@/lib/integrations";
import type { ClassSession } from "@/lib/integrations/timetable/types";
import { can } from "@/lib/permissions";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity, notify, userIdsFor } from "@/lib/services/activity";
import { requireAccess } from "@/lib/session";

/** Everyone in the classes concerned, plus the people who teach them. */
async function audience(departmentId: string, sessions: Pick<ClassSession, "classId" | "facultyId">[]): Promise<string[]> {
  const classes = new Set(sessions.map((s) => s.classId));
  const students = (await campus.listStudents({ departmentId })).filter((s) => s.classId && classes.has(s.classId));
  return userIdsFor([...students.map((s) => s.rollNo), ...new Set(sessions.map((s) => s.facultyId))]);
}

const day = z.string().refine(isIsoDate, "Choose a valid date");
export async function previewReschedule(sourceDate: string): Promise<{ ok: true; sessions: ClassSession[]; people: number } | { ok: false; error: string }> {
  const v = await requireAccess("timetable", "write");
  const p = day.safeParse(sourceDate);
  if (!p.success || !v.departmentId) return { ok: false, error: "Choose a valid date" };
  try {
    const sessions = await timetable.previewReschedule({ departmentId: v.departmentId, sourceDate: p.data });
    return { ok: true, sessions, people: sessions.length ? (await audience(v.departmentId, sessions)).length : 0 };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "The Timetable system did not answer" }; }
}

export async function rescheduleDay(raw: { sourceDate: string; targetDate: string; reason: string }): Promise<ActionResult> {
  const v = await requireAccess("timetable", "write");
  const p = z.object({ sourceDate: day, targetDate: day, reason: z.string().trim().min(3, "Give a short reason, so people know why").max(200) }).safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  if (!v.departmentId) return fail("Your account has no department");
  if (p.data.targetDate < today()) return fail("The new date is in the past");
  try {
    const sessions = await timetable.previewReschedule({ departmentId: v.departmentId, sourceDate: p.data.sourceDate });
    if (!sessions.length) return fail("There are no classes to move on that date");
    await timetable.rescheduleDay({ departmentId: v.departmentId, ...p.data, by: v.name });
    const from = fmtDate(p.data.sourceDate), to = fmtDate(p.data.targetDate);
    await logActivity(v, "Timetable", "Reschedule", `moved the ${v.departmentId} classes of ${from} to ${to} (${p.data.reason})`);
    const people = (await audience(v.departmentId, sessions)).filter((id) => id !== v.id);
    await notify(people, "Timetable", `Classes of ${from} move to ${to}`, `${p.data.reason}. Same times and rooms.`, "/timetable");
    revalidatePath("/", "layout");
    return ok(`Classes moved to ${to}. ${people.length} people notified.`);
  } catch (e) { return fail(e); }
}

export async function actOnTimetable(raw: { classId: string; action: "approve" | "request-changes" | "publish"; note?: string }): Promise<ActionResult> {
  const v = await requireAccess("timetable", "write");
  const p = z.object({ classId: z.string().max(80), action: z.enum(["approve", "request-changes", "publish"]), note: z.string().trim().max(500).optional() }).refine((x) => x.action !== "request-changes" || !!x.note, { message: "Say what should change" }).safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  try {
    const cls = (await campus.listClasses(v.departmentId ?? "none")).find((c) => c.id === p.data.classId);
    if (!cls) return fail("This class is not in your department");
    await timetable.actOnWorkflow({ ...p.data, by: v.name });
    const verb = { approve: "approved", "request-changes": "asked for changes to", publish: "published" }[p.data.action];
    await logActivity(v, "Timetable", verb[0].toUpperCase() + verb.slice(1), `${verb} the timetable of ${cls.label}${p.data.note ? `: “${p.data.note}”` : ""}`);
    if (p.data.action === "publish") {
      const t = await timetable.getTimetable({ scope: "class", id: cls.id });
      await notify(await audience(cls.departmentId, t?.entries ?? []), "Timetable", "New timetable published", cls.label, "/timetable");
    }
    revalidatePath("/department/timetables");
    return ok({ approve: "Timetable approved. Publish it when you are ready.", "request-changes": "Sent back to the Timetable team", publish: "Timetable published. The class has been notified." }[p.data.action]);
  } catch (e) { return fail(e); }
}

export async function allotGuide(raw: { rollNo: string; guideId: string }): Promise<ActionResult> {
  const v = await requireAccess("guideAllotment", "write");
  const p = z.object({ rollNo: z.string().max(30), guideId: z.string().min(1, "Choose a guide").max(30) }).safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  try {
    const student = await campus.getStudent(p.data.rollNo);
    // HOD: BTech and MTech of the own department. Dean: PhD everywhere.
    if (!student || !can(v, "guideAllotment", "write", student.programme) || (student.programme !== "PHD" && student.departmentId !== v.departmentId)) return fail("You cannot allot a guide for this student");
    const guide = await campus.getFaculty(p.data.guideId);
    if (!guide || guide.departmentId !== student.departmentId) return fail("Choose a guide from the student’s department");
    await campus.setAllotment({ ...p.data, by: v.name });
    // TODO(confirm): the LMS keeps the record, and the PhD team reads it.
    if (student.programme === "PHD") await phd.notifyGuideChange(p.data);
    await logActivity(v, "Guide allotment", "Allot", `allotted ${guide.name} as guide to ${student.name} (${student.rollNo})`, student.departmentId);
    await notify(await userIdsFor([student.rollNo]), "Guide", "Your guide is allotted", guide.name, student.programme === "PHD" ? "/advisor" : "/projects");
    await notify(await userIdsFor([guide.id]), "Guide", "New student allotted to you", `${student.name}, ${student.rollNo}`, "/guide-allotment");
    revalidatePath("/guide-allotment");
    return ok(`${guide.name} is now the guide of ${student.name}`);
  } catch (e) { return fail(e); }
}
