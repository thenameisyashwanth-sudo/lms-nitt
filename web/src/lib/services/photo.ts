import "server-only";
import { cache } from "react";
import { getStudentRecord, hasRole, type Viewer } from "@/lib/session";
import { storage } from "@/lib/storage";

export const photoKey = (userId: string) => `photo-${userId}`;

/** The person's own upload first, then the photo in the student record. Null shows their initials. */
export const getPhoto = cache(async (v: Viewer): Promise<{ url: string | null; own: boolean }> => {
  const version = await storage.version(photoKey(v.id));
  // The id and version are only there so a browser never shows an old or someone else's cached photo.
  if (version) return { url: `/api/photo?u=${encodeURIComponent(v.id)}&v=${version}`, own: true };
  const record = hasRole(v, "STUDENT") && v.misId ? await getStudentRecord(v.misId).catch(() => null) : null;
  return { url: record?.photoUrl ?? null, own: false };
});
