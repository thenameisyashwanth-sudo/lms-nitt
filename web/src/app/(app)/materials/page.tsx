import { MaterialList, UploadButton, type MaterialItem } from "./materials";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { ErrorState, PageHeader, Panel } from "@/components/lms/page";
import { cleanParams } from "@/lib/exports/reports";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/services/settings";
import { visibleMaterials } from "@/lib/services/materials";
import { myOfferings, requireAccess } from "@/lib/session";
import { MATERIAL_KINDS, store } from "@/lib/store";

export const metadata = { title: "Learning materials" };

export default async function Materials({ searchParams }: PageProps<"/materials">) {
  const v = await requireAccess("courseMaterial");
  const manage = can(v, "courseMaterial", "write");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const loaded = await attempt(async () => ({ offerings: await myOfferings(v), all: await visibleMaterials(v) }));
  if (loaded.error) return <><PageHeader title="Learning materials" /><Panel><ErrorState system="Common database" message="We need it to know your courses. Try again in a minute." /></Panel></>;
  const { offerings, all } = loaded.data;
  const byId = new Map(offerings.map((o) => [o.id, o]));
  const term = q.q?.toLowerCase();
  const year = (semesterId: string) => semesterId.split("-").slice(0, 2).join("-");
  const list = all.filter((m) => (!q.year || year(m.semesterId) === q.year) && (!q.semester || m.semesterId === q.semester) && (!q.course || m.courseCode === q.course) && (!q.kind || m.kind === q.kind) && (q.status ? m.status === q.status : !manage || m.status !== "Archived") && (!term || `${m.title} ${m.description} ${m.courseName}`.toLowerCase().includes(term)));
  const versions = Map.groupBy(await store.materialVersion.find({ materialId: { in: list.map((m) => m.id) } }, { orderBy: "version", desc: true }), (x) => x.materialId);
  const items: MaterialItem[] = list.map((m) => ({ ...m, classLabel: byId.get(m.offeringId)?.classLabel ?? "", mine: m.ownerId === v.id, versions: (versions.get(m.id) ?? []).map(({ version, fileName, size, uploadedAt }) => ({ version, fileName, size, uploadedAt })) }));
  const unique = <T,>(xs: T[]) => [...new Set(xs)];
  const { maxUploadMb } = await getSettings();
  return (
    <>
      <PageHeader title="Learning materials" description={manage ? "Share notes, slides and assignments with your classes." : "Notes, slides and assignments from your courses."} actions={manage && <UploadButton maxMb={maxUploadMb} offerings={offerings.filter((o) => o.current).map((o) => ({ id: o.id, label: `${o.code} ${o.name}, ${o.classLabel}` }))} />} />
      <Filters className="mb-5" fields={[
        { name: "q", label: "Search", type: "search", placeholder: "Title or topic" },
        { name: "course", label: "Course", type: "select", options: unique(offerings.map((o) => o.code)).map((c) => ({ value: c, label: `${c} ${offerings.find((o) => o.code === c)!.name}` })) },
        { name: "year", label: "Academic year", type: "select", options: unique(offerings.map((o) => year(o.semesterId))).map((y) => ({ value: y, label: y })) },
        { name: "semester", label: "Semester", type: "select", options: [...new Map(offerings.map((o) => [o.semesterId, o.semesterLabel]))].map(([value, label]) => ({ value, label })) },
        { name: "kind", label: "Type", type: "select", options: MATERIAL_KINDS.map((k) => ({ value: k, label: k })) },
        ...(manage ? [{ name: "status", label: "Status", type: "select" as const, allLabel: "Current", options: ["Published", "Draft", "Archived"].map((s) => ({ value: s, label: s })) }] : []),
      ]} />
      <MaterialList items={items} manage={manage} filtered={Object.keys(q).length > 0} maxMb={maxUploadMb} />
    </>
  );
}
