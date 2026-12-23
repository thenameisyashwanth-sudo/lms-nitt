"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { fmtDate } from "@/lib/dates";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity, notify } from "@/lib/services/activity";
import { readCalendarPdf } from "@/lib/services/calendar-file";
import { sheetName } from "@/lib/services/calendar-sheets";
import { getSettings } from "@/lib/services/settings";
import { requireAccess } from "@/lib/session";
import { storage } from "@/lib/storage";
import { EVENT_TYPES, store } from "@/lib/store";

const MODULE = "Academic calendar";
const refresh = () => revalidatePath("/", "layout");

export async function uploadCalendar(form: FormData): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return fail("Choose the calendar PDF");
  const { maxUploadMb } = await getSettings();
  if (file.size > maxUploadMb * 1048576) return fail(`This file is larger than ${maxUploadMb} MB. Export a smaller PDF.`);
  const data = new Uint8Array(await file.arrayBuffer());
  // The first bytes decide, not the name: this file is shown inside the browser later.
  if (new TextDecoder("latin1").decode(data.subarray(0, 5)) !== "%PDF-") return fail("This is not a PDF. Save the calendar as a PDF and upload that.");
  const read = await readCalendarPdf(data).catch(() => undefined);
  if (read === undefined) return fail("This PDF cannot be opened. It may be damaged or locked with a password.");
  const id = randomUUID();
  const storageKey = randomUUID();
  try {
    await storage.put(storageKey, data);
    await store.calendarSheet.insert({ id, programmes: read?.programmes ?? "", session: read?.session ?? "", status: "Draft", days: read?.days ?? [], fileName: file.name.slice(-150), size: file.size, storageKey, uploadedByName: v.name, createdAt: nowIso(), publishedAt: null });
  } catch (e) { return fail(e); }
  await logActivity(v, MODULE, "Upload", `uploaded the calendar “${file.name.slice(-150)}”`);
  refresh();
  return ok(read ? "Calendar read. Check it, then publish." : "PDF saved. Its days could not be read.", `/calendar/upload/${id}`);
}

const names = z.object({ programmes: z.string().trim().min(2, "Say which programmes this calendar is for").max(160), session: z.string().trim().min(4, "Give the session, for example July 2026").max(60) });
export async function publishSheet(id: string, input: z.infer<typeof names>): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const p = names.safeParse(input);
  if (!p.success) return firstIssue(p.error);
  const sheet = await store.calendarSheet.get(z.string().parse(id));
  if (!sheet) return fail("This calendar was removed");
  const same = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const name = sheetName(p.data);
  const first = sheet.status !== "Published";
  await store.calendarSheet.update(sheet.id, { ...p.data, status: "Published", publishedAt: nowIso() });
  for (const old of await store.calendarSheet.find({ status: "Published" })) if (old.id !== sheet.id && same(sheetName(old)) === same(name)) await store.calendarSheet.update(old.id, { status: "Replaced" });
  await logActivity(v, MODULE, "Publish", `published the academic calendar for ${name}`);
  if (first) await notify((await store.user.find({ active: true })).filter((u) => u.id !== v.id).map((u) => u.id), "Calendar", "New academic calendar", name, `/calendar?c=${sheet.id}`);
  refresh();
  return ok(first ? "Calendar published. Everyone has been notified." : "Names saved", `/calendar?c=${sheet.id}`);
}

const dayInput = z.object({ date: z.string(), workingDay: z.number().int().min(1, "Working days start at 1").max(366).nullable(), title: z.string().trim().max(160), type: z.enum(EVENT_TYPES).nullable() });
export async function saveSheetDay(id: string, input: z.infer<typeof dayInput>): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const p = dayInput.safeParse(input);
  if (!p.success) return firstIssue(p.error);
  const sheet = await store.calendarSheet.get(z.string().parse(id));
  if (!sheet?.days.some((d) => d.date === p.data.date)) return fail("This day is not in the calendar");
  const day = { ...p.data, type: p.data.title ? (p.data.type ?? "Event") : null };
  await store.calendarSheet.update(sheet.id, { days: sheet.days.map((d) => (d.date === day.date ? day : d)) });
  await logActivity(v, MODULE, "Edit", `changed ${fmtDate(day.date)} in the ${sheet.status === "Published" ? "published" : "draft"} calendar for ${sheetName(sheet)}`);
  refresh();
  return ok(`${fmtDate(day.date)} saved`);
}

export async function removeSheet(id: string): Promise<ActionResult> {
  const v = await requireAccess("calendar", "write");
  const sheet = await store.calendarSheet.get(z.string().parse(id));
  if (!sheet) return fail("This calendar was already removed");
  await store.calendarSheet.remove(sheet.id);
  await logActivity(v, MODULE, "Delete", `removed the calendar “${sheet.programmes ? sheetName(sheet) : sheet.fileName}”`);
  refresh();
  return ok("Calendar removed", "/calendar/upload");
}
