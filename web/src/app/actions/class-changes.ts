"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { classOf, describeChange } from "@/lib/class-changes";
import { nowIso } from "@/lib/clock";
import { isIsoDate } from "@/lib/dates";
import { campus, IntegrationError } from "@/lib/integrations";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity, notify, userIdsFor } from "@/lib/services/activity";
import { ChangeError, changeOptions, problemWith, problemWithUndo, saveChange, type ChangeInput, type ChangeOptions } from "@/lib/services/class-changes";
import { hasRole, requireAccess, type Viewer } from "@/lib/session";
import { CHANGE_KINDS, store, type ClassChange } from "@/lib/store";

const PAGE = "/class-changes";
const day = z.string().refine(isIsoDate, "Choose a valid date");
const input = z.object({
  key: z.string().max(200), kind: z.enum(CHANGE_KINDS), newDate: day.optional(), newSlot: z.number().int().min(0).max(30).optional(), newRoom: z.string().max(60).optional(), substituteId: z.string().max(40).optional(),
  reason: z.string().trim().min(3, "Give a short reason, so people know why").max(200),
});
/** Only messages written for people are shown. */
const explain = (e: unknown): ActionResult => fail(e instanceof ChangeError || e instanceof IntegrationError ? e.message : "That did not work. Try again.");

/** The class, its usual teacher and the substitute. */
async function tellEveryone(v: Viewer, c: ClassChange, title: string, body: string): Promise<number> {
  const students = (await campus.listStudents({ classId: c.classId })).map((s) => s.rollNo);
  const people = (await userIdsFor([...students, c.facultyId, ...(c.substituteId ? [c.substituteId] : [])])).filter((id) => id !== v.id);
  await notify(people, "Timetable", title, body, "/timetable");
  return people.length;
}
const announce = (v: Viewer, c: ClassChange) => tellEveryone(v, c, `${classOf(c)}: ${c.kind.toLowerCase()}`, `${describeChange(c)}. ${c.reason}.`);

export async function loadChangeOptions(key: string, newDate: string): Promise<{ ok: true; options: ChangeOptions } | { ok: false; error: string }> {
  const v = await requireAccess("classChanges", "write");
  const p = z.object({ key: z.string().max(200), newDate: day }).safeParse({ key, newDate });
  if (!p.success) return { ok: false, error: "Choose a valid date" };
  try { return { ok: true, options: await changeOptions(v, p.data.key, p.data.newDate) }; }
  catch (e) { const r = explain(e); return { ok: false, error: r.ok ? "" : r.error }; }
}

/** Faculty send a request to the HOD. The HOD's own change counts at once. */
export async function changeClass(raw: ChangeInput): Promise<ActionResult> {
  const v = await requireAccess("classChanges", "write");
  const p = input.safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  try {
    const c = await saveChange(v, p.data);
    if (c.status === "Approved") {
      await logActivity(v, "Timetable", "Change class", `changed ${classOf(c)}: ${describeChange(c)} (${c.reason})`, c.departmentId);
      const told = await announce(v, c);
      revalidatePath("/", "layout");
      return ok(`Class changed. ${told} people notified.`);
    }
    await logActivity(v, "Timetable", "Request change", `asked to change ${classOf(c)}: ${describeChange(c)} (${c.reason})`, c.departmentId);
    const heads = (await store.user.find({ roles: { has: "HOD" }, departmentId: c.departmentId, active: true })).map((u) => u.id);
    await notify(heads, "Timetable", `${v.name} asks to change a class`, `${classOf(c)}. ${describeChange(c)}.`, PAGE);
    revalidatePath("/", "layout");
    return ok("Request sent to your HOD");
  } catch (e) { return explain(e); }
}

export async function decideChange(raw: { id: string; approve: boolean; note?: string }): Promise<ActionResult> {
  const v = await requireAccess("classChanges", "write");
  const p = z.object({ id: z.string().max(60), approve: z.boolean(), note: z.string().trim().max(300).optional() }).refine((x) => x.approve || !!x.note, { message: "Say why, so your colleague knows" }).safeParse(raw);
  if (!p.success) return firstIssue(p.error);
  if (!hasRole(v, "HOD")) return fail("Only the HOD can decide on a request");
  try {
    const c = await store.classChange.get(p.data.id);
    if (!c || c.departmentId !== v.departmentId) return fail("This request is not from your department");
    if (c.status !== "Requested") return fail("This request is already settled");
    // TODO(confirm): a HOD who also teaches can approve their own request, because they could make the change directly.
    const problem = p.data.approve ? await problemWith(v, c) : null;
    if (problem) return fail(problem);
    const done = await store.classChange.update(c.id, { status: p.data.approve ? "Approved" : "Declined", activeKey: p.data.approve ? c.activeKey : null, note: p.data.note || null, decidedByName: v.name, decidedAt: nowIso() });
    await logActivity(v, "Timetable", p.data.approve ? "Approve change" : "Decline change", `${p.data.approve ? "approved" : "declined"} the change of ${classOf(c)}: ${describeChange(c)}`);
    if (p.data.approve) {
      const told = await announce(v, done);
      revalidatePath("/", "layout");
      return ok(`Change approved. ${told} people notified.`);
    }
    await notify([c.requestedById].filter((id) => id !== v.id), "Timetable", `Your request for ${c.courseCode} was declined`, p.data.note ?? "", PAGE);
    revalidatePath("/", "layout");
    return ok("Request declined");
  } catch (e) { return explain(e); }
}

/** Faculty take back a waiting request. The HOD takes back an approved change. */
export async function withdrawChange(id: string): Promise<ActionResult> {
  const v = await requireAccess("classChanges", "write");
  if (!z.string().max(60).safeParse(id).success) return fail("Reload the page and try again");
  try {
    const c = await store.classChange.get(id);
    const head = hasRole(v, "HOD");
    if (!c || (head ? c.departmentId !== v.departmentId : c.requestedById !== v.id)) return fail("This change is not yours");
    if (c.status !== (head ? "Approved" : "Requested")) return fail("This change is already settled");
    if (head) {
      const problem = await problemWithUndo(c);
      if (problem) return fail(problem);
    }
    await store.classChange.update(c.id, { status: "Withdrawn", activeKey: null, decidedByName: v.name, decidedAt: nowIso() });
    await logActivity(v, "Timetable", head ? "Undo change" : "Withdraw request", `${head ? "undid the change of" : "withdrew the request for"} ${classOf(c)}`, c.departmentId);
    if (head) await tellEveryone(v, c, `${classOf(c)}: back to normal`, `The change was undone. ${c.startTime}, ${c.room}, ${c.facultyName}.`);
    revalidatePath("/", "layout");
    return ok(head ? "Change undone. Everyone was told." : "Request withdrawn");
  } catch (e) { return explain(e); }
}
