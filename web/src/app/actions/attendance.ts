"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { fmtDate } from "@/lib/dates";
import { campus } from "@/lib/integrations";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity } from "@/lib/services/activity";
import { editWindow, findOwnSession } from "@/lib/services/attendance";
import { requireAccess } from "@/lib/session";
import { store, type AttendanceDraft } from "@/lib/store";

const input = z.object({ key: z.string().max(200), absentees: z.array(z.string().max(30)).max(500) });

export async function saveDraft(raw: z.infer<typeof input>): Promise<ActionResult> {
  const v = await requireAccess("studentAttendance", "write");
  const p = input.safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  try {
    const session = await findOwnSession(v, p.data.key);
    if (!session) return fail("This class is not in your timetable");
    const window = await editWindow(session.date);
    if (!window.open) return fail(window.reason);
    const existing = await store.attendanceDraft.get(p.data.key);
    if (existing?.status === "Entered in MIS") return fail("This session is already marked as entered in MIS. Move it back to pending first.");
    const roster = await campus.getRoster(session.offeringId);
    const known = new Set(roster.map((r) => r.rollNo));
    const absentees = [...new Set(p.data.absentees)].sort();
    if (absentees.some((r) => !known.has(r))) return fail("The class list has changed. Reload the page and check your marks.");
    const now = nowIso();
    const draft: AttendanceDraft = {
      id: p.data.key, offeringId: session.offeringId, courseCode: session.code, courseName: session.name, classLabel: session.classLabel, date: session.date, slot: session.slot, startTime: session.start, endTime: session.end,
      facultyId: v.misId!, absentees, total: roster.length, status: "Not yet in MIS", createdAt: existing?.createdAt ?? now, updatedAt: now, enteredAt: null,
    };
    await store.attendanceDraft.put(draft);
    const before = new Set(existing?.absentees);
    const nowAbsent = absentees.filter((r) => !before.has(r));
    const nowPresent = existing ? existing.absentees.filter((r) => !absentees.includes(r)) : [];
    const change = existing ? [nowAbsent.length && `now absent: ${nowAbsent.join(", ")}`, nowPresent.length && `now present: ${nowPresent.join(", ")}`].filter(Boolean).join("; ") || "no changes" : `${absentees.length} absent of ${roster.length}`;
    await logActivity(v, "Attendance assistant", existing ? "Edit draft" : "Save draft", `${existing ? "edited" : "saved"} draft attendance for ${session.code} on ${fmtDate(session.date)}, ${session.start} (${change})`);
    revalidatePath("/", "layout");
    return ok(`Draft saved. ${roster.length - absentees.length} present, ${absentees.length} absent.`);
  } catch (e) {
    return fail(e);
  }
}

/** Marks the faculty member's own drafts as entered in MIS, or moves them back to pending. */
export async function setDraftStatus(ids: string[], entered: boolean): Promise<ActionResult> {
  const v = await requireAccess("studentAttendance", "write");
  const list = z.array(z.string().max(200)).min(1).max(500).safeParse(ids);
  if (!list.success) return fail("Choose at least one session");
  const drafts = await store.attendanceDraft.find({ facultyId: v.misId ?? "", id: { in: list.data } });
  if (!drafts.length) return fail("Those sessions are not in your list any more");
  const now = nowIso();
  for (const d of drafts) await store.attendanceDraft.update(d.id, { status: entered ? "Entered in MIS" : "Not yet in MIS", enteredAt: entered ? now : null, updatedAt: now });
  const what = drafts.length === 1 ? `${drafts[0].courseCode} on ${fmtDate(drafts[0].date)}, ${drafts[0].startTime}` : `${drafts.length} attendance drafts`;
  await logActivity(v, "Attendance assistant", entered ? "Mark entered" : "Move to pending", entered ? `marked ${what} as entered in MIS` : `moved ${what} back to pending`);
  revalidatePath("/", "layout");
  return ok(entered ? `${drafts.length === 1 ? "Session" : `${drafts.length} sessions`} marked as entered in MIS` : "Moved back to pending");
}
