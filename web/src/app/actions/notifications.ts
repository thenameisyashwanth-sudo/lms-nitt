"use server";
import { revalidatePath } from "next/cache";
import { nowIso } from "@/lib/clock";
import { ok, type ActionResult } from "@/lib/result";
import { requireViewer } from "@/lib/session";
import { store } from "@/lib/store";

export async function markAllRead(): Promise<ActionResult> {
  const v = await requireViewer();
  for (const n of await store.notification.find({ userId: v.id, readAt: null })) await store.notification.update(n.id, { readAt: nowIso() });
  revalidatePath("/", "layout");
  return ok("All notifications marked as read");
}

export async function markRead(id: string): Promise<void> {
  const v = await requireViewer();
  const n = await store.notification.get(String(id));
  if (n?.userId === v.id && !n.readAt) { await store.notification.update(n.id, { readAt: nowIso() }); revalidatePath("/", "layout"); }
}
