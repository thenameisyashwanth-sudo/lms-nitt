import { WorkflowList } from "./workflows";
import { attempt } from "@/components/lms/integrated";
import { PortalLink } from "@/components/lms/portal-link";
import { ErrorState, PageHeader, Panel, TextLink } from "@/components/lms/page";
import { campus, portals, timetable } from "@/lib/integrations";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Department timetables" };

// TODO(confirm): the HOD approves and publishes; the Timetable team generates.
export default async function DepartmentTimetables({ searchParams }: PageProps<"/department/timetables">) {
  const v = await requireAccess("timetable", "write");
  const { class: opened } = await searchParams;
  const dept = v.departmentId ?? "none";
  const loaded = await attempt(async () => ({ workflows: await timetable.listWorkflows(dept), faculty: await campus.listFaculty(dept) }));
  const head = <PageHeader title="Department timetables" source="Timetable" description="The Timetable team prepares them. You approve and publish." actions={<PortalLink href={portals.timetable} label="Open the Timetable app" />} />;
  if (loaded.error) return <>{head}<Panel><ErrorState system={loaded.error.system} /></Panel></>;
  return (
    <>
      {head}
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <WorkflowList items={loaded.data.workflows} opened={typeof opened === "string" ? opened : undefined} />
        <Panel title="Faculty timetables" flush><ul className="divide-y">{loaded.data.faculty.map((f) => <li key={f.id} className="flex items-center justify-between px-4 py-3 text-sm sm:px-5"><span className="font-medium">{f.name}</span><TextLink href={`/timetable?scope=faculty&id=${f.id}`}>View</TextLink></li>)}</ul></Panel>
      </div>
    </>
  );
}
