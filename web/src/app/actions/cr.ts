"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nowIso, nowIst } from "@/lib/clock";
import { fmtDate } from "@/lib/dates";
import { campus, timetable } from "@/lib/integrations";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity } from "@/lib/services/activity";
import { requireAccess } from "@/lib/session";
import { CR_STATUSES, store } from "@/lib/store";

const input = z.object({ slot: z.number().int(), offeringId: z.string().max(120), status: z.enum(CR_STATUSES), substituteName: z.string().trim().max(120).optional(), remark: z.string().trim().max(300).optional() })
  .refine((x) => x.status !== "Substitute" || !!x.substituteName, { message: "Enter the name of the substitute" });

/** The CR marks today's classes of their own class, once each class has started. */
export async function markFacultyAttendance(raw: z.infer<typeof input>): Promise<ActionResult> {
  const v = await requireAccess("facultyAttendance", "write");
  const p = input.safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  if (!v.crClassId) return fail("Your account is not linked to a class. Ask the LMS administrator.");
  try {
    const { date, time } = nowIst();
    const session = (await timetable.getSessions({ scope: "class", id: v.crClassId }, date)).find((s) => s.slot === p.data.slot && s.offeringId === p.data.offeringId);
    if (!session) return fail("This class is not on today’s timetable");
    if (session.start > time) return fail(`You can mark this class after it starts at ${session.start}`);
    const cls = (await campus.listClasses()).find((c) => c.id === v.crClassId);
    const id = `${v.crClassId}_${date}_${session.slot}`;
    const before = await store.crRecord.get(id);
    await store.crRecord.put({
      id, classId: v.crClassId, classLabel: session.classLabel, departmentId: cls?.departmentId ?? v.departmentId ?? "", offeringId: session.offeringId, courseCode: session.code, courseName: session.name, date, slot: session.slot, startTime: session.start, endTime: session.end,
      facultyId: session.facultyId, facultyName: session.facultyName, status: p.data.status, substituteName: p.data.status === "Substitute" ? p.data.substituteName! : null, remark: p.data.remark || null, markedByName: v.name, updatedAt: nowIso(),
    });
    await logActivity(v, "Faculty attendance", before ? "Change mark" : "Mark class", `${before ? `changed ${session.code} from ${before.status.toLowerCase()} to` : `marked ${session.code} as`} ${p.data.status.toLowerCase()} on ${fmtDate(date)}, ${session.start}`);
    revalidatePath("/cr");
    return ok(`${session.code} marked as ${p.data.status.toLowerCase()}`);
  } catch (e) { return fail(e); }
}
