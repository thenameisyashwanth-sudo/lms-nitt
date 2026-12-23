import "server-only";
import { today } from "@/lib/clock";
import { addDays, isIsoDate } from "@/lib/dates";
import { timetable } from "@/lib/integrations";
import type { ClassSession } from "@/lib/integrations/timetable/types";
import type { Viewer } from "@/lib/session";
import { sessionKey } from "@/lib/sessions-view";
import { getSettings } from "./settings";

export function parseSessionKey(key: string): { offeringId: string; date: string; slot: number } | null {
  const m = /^([\w-]+)_(\d{4}-\d{2}-\d{2})_(\d{1,2})$/.exec(key);
  return m && isIsoDate(m[2]) ? { offeringId: m[1], date: m[2], slot: Number(m[3]) } : null;
}

/** The class behind a key, only if this faculty member really teaches it on that date. */
export async function findOwnSession(v: Viewer, key: string): Promise<ClassSession | null> {
  const k = parseSessionKey(key);
  if (!k || !v.misId) return null;
  return (await timetable.getSessions({ scope: "faculty", id: v.misId }, k.date)).find((s) => sessionKey(s) === key) ?? null;
}

export type EditWindow = { open: true; until: string } | { open: false; reason: string };
export async function editWindow(date: string): Promise<EditWindow> {
  const { attendanceEditDays } = await getSettings();
  const until = addDays(date, attendanceEditDays);
  const now = today();
  if (date > now) return { open: false, reason: "This class has not happened yet." };
  if (now > until) return { open: false, reason: "The time to edit this draft is over. Correct it directly in MIS." };
  return { open: true, until };
}
