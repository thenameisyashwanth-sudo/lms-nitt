import Link from "next/link";
import { DataTable } from "@/components/lms/data-table";
import { attempt } from "@/components/lms/integrated";
import { ErrorState, PageHeader, Panel } from "@/components/lms/page";
import { campus } from "@/lib/integrations";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Institute overview" };

export default async function Institute() {
  await requireAccess("instituteOverview");
  const loaded = await attempt(() => campus.listDepartmentStats());
  return (
    <>
      <PageHeader title="Institute overview" source="Common database" description="Open a department for its classes and faculty." />
      <Panel flush>{loaded.error ? <ErrorState system="Common database" /> : <DataTable caption="Departments" columns={[{ key: "name", header: "Department" }, { key: "faculty", header: "Faculty", align: "right" }, { key: "btech", header: "BTech", align: "right", wide: true }, { key: "mtech", header: "MTech", align: "right", wide: true }, { key: "phd", header: "PhD", align: "right", wide: true }, { key: "courses", header: "Courses", align: "right", wide: true }]} rows={loaded.data.map((d) => ({ id: d.departmentId, values: { name: d.name }, cells: { name: <Link href={`/institute/${d.departmentId}`} className="font-medium hover:underline">{d.name}</Link>, faculty: d.faculty, btech: d.btech, mtech: d.mtech, phd: d.phd, courses: d.courses } }))} />}</Panel>
    </>
  );
}
