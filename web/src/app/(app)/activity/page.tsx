import { ActivityList } from "@/components/lms/activity-list";
import { Downloads } from "@/components/lms/downloads";
import { Filters } from "@/components/lms/filters";
import { PageHeader, Panel } from "@/components/lms/page";
import { cleanParams } from "@/lib/exports/reports";
import { ACTIVITY_MODULES, filterActivity } from "@/lib/services/queries";
import { requireViewer } from "@/lib/session";

export const metadata = { title: "My activity" };

export default async function MyActivity({ searchParams }: PageProps<"/activity">) {
  const v = await requireViewer();
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const rows = (await filterActivity(v, "mine", q)).slice(0, 200);
  return (
    <>
      <PageHeader title="My activity" description="What you have done in the LMS. Only you and the LMS administrators can see this." actions={<Downloads kind="my-activity" formats={["pdf", "xlsx"]} params={q} />} />
      <Filters className="mb-5" fields={[{ name: "module", label: "Module", type: "select", options: ACTIVITY_MODULES.map((m) => ({ value: m, label: m })) }, { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" }]} />
      <Panel flush><ActivityList rows={rows} own /></Panel>
    </>
  );
}
