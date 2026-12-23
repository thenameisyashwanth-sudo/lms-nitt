import { ActivityList } from "@/components/lms/activity-list";
import { Downloads } from "@/components/lms/downloads";
import { Filters } from "@/components/lms/filters";
import { PageHeader, Panel } from "@/components/lms/page";
import { cleanParams } from "@/lib/exports/reports";
import { ACTIVITY_MODULES, filterActivity } from "@/lib/services/queries";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Department activity" };

export default async function DepartmentActivity({ searchParams }: PageProps<"/department/activity">) {
  const v = await requireAccess("departmentActivity");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  return (
    <>
      <PageHeader title="Department activity" description={`Actions by people in ${v.departmentId}.`} actions={<Downloads kind="department-activity" formats={["pdf", "xlsx"]} params={q} />} />
      <Filters className="mb-5" fields={[{ name: "user", label: "Person", type: "search", placeholder: "Name" }, { name: "module", label: "Module", type: "select", options: ACTIVITY_MODULES.map((m) => ({ value: m, label: m })) }, { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" }]} />
      <Panel flush><ActivityList rows={(await filterActivity(v, "department", q)).slice(0, 200)} /></Panel>
    </>
  );
}
