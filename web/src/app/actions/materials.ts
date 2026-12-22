"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nowIso } from "@/lib/clock";
import { campus } from "@/lib/integrations";
import type { Offering } from "@/lib/integrations/campus/types";
import { fail, firstIssue, ok, type ActionResult } from "@/lib/result";
import { logActivity, notify, userIdsFor } from "@/lib/services/activity";
import { getSettings } from "@/lib/services/settings";
import { myOfferings, requireAccess, type Viewer } from "@/lib/session";
import { storage } from "@/lib/storage";
import { MATERIAL_KINDS, store, type Material, type MaterialStatus } from "@/lib/store";
import { ALLOWED_EXTENSIONS } from "@/lib/uploads";

const details = z.object({
  title: z.string().trim().min(3, "Give the material a title of at least 3 letters").max(140), description: z.string().trim().max(1000), kind: z.enum(MATERIAL_KINDS),
  unit: z.preprocess((x) => (x === "" || x == null ? null : Number(x)), z.number().int().min(1).max(12).nullable()),
});

async function checkFile(file: FormDataEntryValue | null): Promise<File | string> {
  if (!(file instanceof File) || !file.size) return "Choose a file to upload";
  const { maxUploadMb } = await getSettings();
  if (file.size > maxUploadMb * 1048576) return `This file is larger than ${maxUploadMb} MB. Compress it or split it.`;
  if (!ALLOWED_EXTENSIONS.includes(file.name.split(".").pop()?.toLowerCase() ?? "")) return `This file type is not allowed. Use ${ALLOWED_EXTENSIONS.join(", ")}.`;
  return file;
}
async function addVersion(materialId: string, version: number, file: File): Promise<void> {
  const storageKey = randomUUID();
  await storage.put(storageKey, new Uint8Array(await file.arrayBuffer()));
  await store.materialVersion.insert({ id: randomUUID(), materialId, version, fileName: file.name.slice(-150), mimeType: file.type || "application/octet-stream", size: file.size, storageKey, uploadedAt: nowIso() });
}
/** The course must be one this person teaches. Ownership is checked on every change, not only in the page. */
async function ownMaterial(v: Viewer, id: unknown): Promise<Material | null> {
  const m = await store.material.get(z.string().parse(id));
  return m && m.ownerId === v.id && (await myOfferings(v)).some((o) => o.id === m.offeringId) ? m : null;
}
async function tellStudents(m: Pick<Material, "offeringId" | "courseCode" | "title" | "kind">): Promise<void> {
  const roster = await campus.getRoster(m.offeringId);
  await notify(await userIdsFor(roster.map((r) => r.rollNo)), "Material", `New ${m.kind.toLowerCase()} in ${m.courseCode}`, m.title, `/materials?course=${encodeURIComponent(m.courseCode)}`);
}

export async function uploadMaterial(form: FormData): Promise<ActionResult> {
  const v = await requireAccess("courseMaterial", "write");
  const p = details.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  try {
    const offering: Offering | undefined = (await myOfferings(v)).find((o) => o.id === form.get("offeringId"));
    if (!offering) return fail("Choose one of your courses");
    const file = await checkFile(form.get("file"));
    if (typeof file === "string") return fail(file);
    const publish = form.get("publish") === "on";
    const now = nowIso();
    const m: Material = { id: randomUUID(), offeringId: offering.id, courseCode: offering.code, courseName: offering.name, classId: offering.classId, semesterId: offering.semesterId, ...p.data, status: publish ? "Published" : "Draft", ownerId: v.id, ownerName: v.name, createdAt: now, updatedAt: now };
    await addVersion(m.id, 1, file);
    await store.material.insert(m);
    await logActivity(v, "Learning materials", "Upload", `uploaded “${m.title}” to ${m.courseCode}${publish ? "" : " as a draft"}`);
    if (publish) await tellStudents(m);
    revalidatePath("/materials");
    return ok(publish ? "Material published. Students have been notified." : "Saved as a draft. Only you can see it.");
  } catch (e) { return fail(e); }
}

export async function editMaterial(id: string, form: FormData): Promise<ActionResult> {
  const v = await requireAccess("courseMaterial", "write");
  const m = await ownMaterial(v, id);
  if (!m) return fail("This material is not yours to change");
  const p = details.safeParse(Object.fromEntries(form));
  if (!p.success) return firstIssue(p.error);
  const replacement = form.get("file");
  const hasFile = replacement instanceof File && replacement.size > 0;
  if (hasFile) {
    const file = await checkFile(replacement);
    if (typeof file === "string") return fail(file);
    const versions = await store.materialVersion.find({ materialId: m.id });
    await addVersion(m.id, Math.max(0, ...versions.map((x) => x.version)) + 1, file);
  }
  await store.material.update(m.id, { ...p.data, updatedAt: nowIso() });
  await logActivity(v, "Learning materials", hasFile ? "New version" : "Edit", `${hasFile ? "uploaded a new version of" : "edited"} “${p.data.title}” in ${m.courseCode}`);
  revalidatePath("/materials");
  return ok(hasFile ? "New version saved. Earlier versions stay available." : "Changes saved");
}

export async function setMaterialStatus(id: string, status: MaterialStatus): Promise<ActionResult> {
  const v = await requireAccess("courseMaterial", "write");
  const next = z.enum(["Draft", "Published", "Archived"]).parse(status);
  const m = await ownMaterial(v, id);
  if (!m) return fail("This material is not yours to change");
  if (m.status === next) return ok("Nothing to change");
  await store.material.update(m.id, { status: next, updatedAt: nowIso() });
  const verb = next === "Published" ? "published" : next === "Archived" ? "archived" : m.status === "Archived" ? "restored" : "unpublished";
  await logActivity(v, "Learning materials", verb[0].toUpperCase() + verb.slice(1), `${verb} “${m.title}” in ${m.courseCode}`);
  if (next === "Published") await tellStudents(m).catch(() => {});
  revalidatePath("/materials");
  return ok({ published: "Published. Students have been notified.", archived: "Archived. Students can no longer see it.", restored: "Restored as a draft", unpublished: "Unpublished. Students can no longer see it." }[verb]!);
}
