"use server";
import { revalidatePath } from "next/cache";
import { fail, ok, type ActionResult } from "@/lib/result";
import { logActivity } from "@/lib/services/activity";
import { photoKey } from "@/lib/services/photo";
import { requireViewer } from "@/lib/session";
import { storage } from "@/lib/storage";

const MAX_BYTES = 1048576;

/** The browser sends a small square JPEG, but a request can be made by hand, so size and type are checked again. */
export async function savePhoto(form: FormData): Promise<ActionResult> {
  const v = await requireViewer();
  const file = form.get("photo");
  if (!(file instanceof File) || !file.size) return fail("Choose a photo");
  if (file.size > MAX_BYTES) return fail("This photo is too large. Choose a smaller one.");
  const data = new Uint8Array(await file.arrayBuffer());
  if (data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) return fail("This is not a photo we can use. Choose a JPG or PNG.");
  try { await storage.put(photoKey(v.id), data); } catch (e) { return fail(e); }
  await logActivity(v, "Account", "Photo", "changed your profile photo");
  revalidatePath("/", "layout");
  return ok("Photo saved");
}

export async function removePhoto(): Promise<ActionResult> {
  const v = await requireViewer();
  try { await storage.remove(photoKey(v.id)); } catch (e) { return fail(e); }
  await logActivity(v, "Account", "Photo", "removed your profile photo");
  revalidatePath("/", "layout");
  return ok("Photo removed");
}
