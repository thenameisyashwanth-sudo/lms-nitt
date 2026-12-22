import { notFound } from "next/navigation";
import { DataTable } from "@/components/lms/data-table";
import { attempt } from "@/components/lms/integrated";
import { ErrorState, Figures, PageHeader, Panel } from "@/components/lms/page";
import { campus } from "@/lib/integrations";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Department" };

export default async function InstituteDepartment({ params }: PageProps<"/institute/[dept]">) {
  await requireAccess("instituteOverview");
  const { dept } = await params;
  const crumbs = [{ label: "Institute overview", href: "/institute" }];
  const loaded = await attempt(async () => { const [stats, faculty, classes] = await Promise.all([campus.listDepartmentStats(), campus.listFaculty(dept), campus.listClasses(dept)]); return { stats: stats.find((d) => d.departmentId === dept), faculty, classes }; });
  if (loaded.error) return <><PageHeader title="Department" crumbs={crumbs} /><Panel><ErrorState system="Common database" /></Panel></>;
  const { stats: d, faculty, classes } = loaded.data;
  if (!d) notFound();
  return (
    <>
      <PageHeader title={d.name} crumbs={crumbs} source="Common database" />
      <div className="mb-5"><Figures items={[{ label: "Faculty", value: d.faculty }, { label: "BTech students", value: d.btech }, { label: "MTech students", value: d.mtech }, { label: "PhD scholars", value: d.phd }, { label: "Courses this semester", value: d.courses }]} /></div>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Classes" flush><DataTable caption="Classes" columns={[{ key: "label", header: "Class" }, { key: "batch", header: "Batch", wide: true }, { key: "strength", header: "Students", align: "right" }]} rows={classes.map((c) => ({ id: c.id, cells: { label: c.label, batch: c.batch, strength: c.strength } }))} /></Panel>
        <Panel title="Faculty" flush><DataTable caption="Faculty" columns={[{ key: "name", header: "Name" }, { key: "designation", header: "Designation" }]} rows={faculty.map((f) => ({ id: f.id, cells: { name: f.name, designation: f.designation } }))} /></Panel>
      </div>
    </>
  );
}
