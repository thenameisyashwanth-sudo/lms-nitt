import "server-only";
import { hasRole, myOfferings, type Viewer } from "@/lib/session";
import { store, type Material } from "@/lib/store";

/** Published materials of the student's own courses, or everything in a faculty member's own courses. */
export async function visibleMaterials(v: Viewer): Promise<Material[]> {
  const ids = (await myOfferings(v)).map((o) => o.id);
  if (hasRole(v, "STUDENT")) return store.material.find({ offeringId: { in: ids }, status: "Published" }, { orderBy: "updatedAt", desc: true });
  if (hasRole(v, "FACULTY")) return store.material.find({ offeringId: { in: ids } }, { orderBy: "updatedAt", desc: true });
  return [];
}

export const fmtSize = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
