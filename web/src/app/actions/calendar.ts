"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { fmtRange, isIsoDate } from "@/lib/dates";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { calendarChanges, getCalendar, toSnapshot } from "@/lib/services/calendar";
import { logActivity, notify } from "@/lib/services/activity";
import { requireAccess } from "@/lib/session";
import { EVENT_TYPES, store } from "@/lib/store";

const eventSchema = z.object({
  id: z.string().max(200).optional(), title: z.string().trim().min(3, "Give the event a title of at least 3 letters").max(120), type: z.enum(EVENT_TYPES),
  startDate: z.string().refine(isIsoDate, "Choose a start date"), endDate: z.string().refine(isIsoDate, "Choose an end date"), description: z.string().trim().max(500),
}).refine((e) => e.endDate >= e.startDate, { message: "The end date is before the start date", path: ["endDate"] });
export type EventInput = z.infer<typeof eventSchema>;

export async function saveEvent(input: EventInput): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const p = eventSchema.safeParse(input);
  if (!p.success) return firstIssue(p.error);
  const { id, ...data } = p.data;
  if (id && !(await store.calendarEvent.get(id))) return fail("This event was already deleted");
  await store.calendarEvent.put({ ...data, id: id ?? randomUUID(), updatedAt: nowIso() });
  await logActivity(v, "Academic calendar", id ? "Edit" : "Create", `${id ? "edited" : "added"} “${data.title}” (${fmtRange(data.startDate, data.endDate)}) in the draft calendar`);
  revalidatePath("/calendar/edit");
  return ok(id ? "Event saved to the draft" : "Event added to the draft");
}

export async function deleteEvent(id: string): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const event = await store.calendarEvent.get(z.string().parse(id));
  if (!event) return fail("This event was already deleted");
  await store.calendarEvent.remove(event.id);
  await logActivity(v, "Academic calendar", "Delete", `removed “${event.title}” from the draft calendar`);
  revalidatePath("/calendar/edit");
  return ok("Event removed from the draft");
}

export async function publishCalendar(note: string): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const text = z.string().trim().max(200).safeParse(note);
  if (!text.success) return firstIssue(text.error);
  const [working, live] = await Promise.all([store.calendarEvent.find(), getCalendar()]);
  const diff = calendarChanges(working, live.events);
  const count = diff.added.length + diff.changed.length + diff.removed.length;
  if (!count) return fail("There is nothing new to publish");
  const version = (live.version?.version ?? 0) + 1;
  await store.calendarVersion.insert({ id: randomUUID(), version, note: text.data || `${count} ${count === 1 ? "change" : "changes"}`, publishedByName: v.name, publishedAt: nowIso(), snapshot: working.map(toSnapshot) });
  await logActivity(v, "Academic calendar", "Publish", `published academic calendar version ${version}`);
  await notify((await store.user.find({ active: true })).filter((u) => u.id !== v.id).map((u) => u.id), "Calendar", "Academic calendar updated", text.data || `Version ${version} is out`, "/calendar");
  revalidatePath("/", "layout");
  return ok(`Version ${version} published`);
}

export async function restoreVersion(id: string): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const version = await store.calendarVersion.get(z.string().parse(id));
  if (!version) return fail("That version no longer exists");
  const keep = new Set(version.snapshot.map((e) => e.id));
  for (const e of await store.calendarEvent.find()) if (!keep.has(e.id)) await store.calendarEvent.remove(e.id);
  for (const e of version.snapshot) await store.calendarEvent.put({ ...e, updatedAt: nowIso() });
  await logActivity(v, "Academic calendar", "Restore", `loaded calendar version ${version.version} into the draft`);
  revalidatePath("/calendar/edit");
  return ok(`Version ${version.version} is now the draft. Publish it to make it live.`);
}
