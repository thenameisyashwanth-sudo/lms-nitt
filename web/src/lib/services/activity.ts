import "server-only";
import { randomUUID } from "node:crypto";
import { nowIso } from "@/lib/clock";
import { roleLabel, type Viewer } from "@/lib/session";
import { store, type Notification } from "@/lib/store";
import { getSettings } from "./settings";

/** `message` completes the sentence "You …", for example: uploaded “Unit 3 notes” to CS201 */
export async function logActivity(v: Viewer, module: string, action: string, message: string, departmentId: string | null = v.departmentId): Promise<void> {
  await store.activity.insert({ id: randomUUID(), userId: v.id, userName: v.name, role: roleLabel(v), module, action, message, departmentId, at: nowIso() });
}

type Kind = "Material" | "Timetable" | "Calendar" | "Guide";
export async function notify(userIds: string[], kind: Kind, title: string, body: string, href: string): Promise<void> {
  const settings = await getSettings();
  if ((kind === "Material" && !settings.notifyMaterials) || (kind === "Timetable" && !settings.notifyTimetable) || (kind === "Calendar" && !settings.notifyCalendar)) return;
  const createdAt = nowIso();
  await store.notification.insert(...[...new Set(userIds)].map((userId): Notification => ({ id: randomUUID(), userId, kind, title, body, href, createdAt, readAt: null })));
}

/** LMS accounts for people identified by MIS ids (roll numbers or faculty ids). */
export async function userIdsFor(misIds: string[]): Promise<string[]> {
  return (await store.user.find({ misId: { in: misIds }, active: true })).map((u) => u.id);
}
