import { storage } from "@/lib/storage";
import { logActivity } from "@/lib/services/activity";
import { can } from "@/lib/permissions";
import { getViewer } from "@/lib/session";
import { visibleMaterials } from "@/lib/services/materials";
import { store } from "@/lib/store";

/** Download a material. `?v=2` picks an older version. Scope is checked against the viewer's own courses. */
export async function GET(request: Request, { params }: RouteContext<"/api/materials/[id]">) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first", { status: 401 });
  const { id } = await params;
  const material = can(v, "courseMaterial", "read") ? (await visibleMaterials(v)).find((m) => m.id === id) : undefined;
  if (!material) return new Response("This material is not available to you", { status: 404 });
  const versions = await store.materialVersion.find({ materialId: id }, { orderBy: "version", desc: true });
  const asked = Number(new URL(request.url).searchParams.get("v"));
  const file = asked ? versions.find((x) => x.version === asked) : versions[0];
  const data = file && (await storage.get(file.storageKey));
  if (!file || !data) return new Response("The file is missing from storage. Ask the course faculty to upload it again.", { status: 404 });
  await logActivity(v, "Learning materials", "Download", `downloaded “${material.title}” from ${material.courseCode}`);
  // Always sent as a download, so an uploaded file can never run as a page on this site.
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(data.byteLength), "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="${file.fileName.replace(/[^\w. -]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}` } });
}
