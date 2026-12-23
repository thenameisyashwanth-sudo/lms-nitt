import { DataTable } from "@/components/lms/data-table";
import { Downloads } from "@/components/lms/downloads";
import { Filters } from "@/components/lms/filters";
import { EmptyState, PageHeader, Panel } from "@/components/lms/page";
import { fmtDateTime } from "@/lib/dates";
import { cleanParams } from "@/lib/exports/reports";
import { ACTIVITY_MODULES, filterActivity } from "@/lib/services/queries";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Full activity log" };
const LIMIT = 500;

export default async function AuditLog({ searchParams }: PageProps<"/admin/activity">) {
  const v = await requireAccess("auditLog");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const [rows, all] = await Promise.all([filterActivity(v, "all", q), filterActivity(v, "all", {})]);
  const options = (xs: string[]) => [...new Set(xs)].sort().map((x) => ({ value: x, label: x }));
  return (
    <>
      <PageHeader title="Full activity log" description={rows.length > LIMIT ? `Showing the newest ${LIMIT} of ${rows.length}. Export to see the rest.` : `${rows.length} entries. The log cannot be edited.`} actions={<Downloads kind="audit-log" formats={["xlsx", "csv", "pdf"]} params={q} />} />
      <Filters className="mb-5" fields={[{ name: "user", label: "Person", type: "search", placeholder: "Name" }, { name: "role", label: "Role", type: "select", options: options(all.map((a) => a.role)) }, { name: "module", label: "Module", type: "select", options: ACTIVITY_MODULES.map((m) => ({ value: m, label: m })) }, { name: "action", label: "Action", type: "select", options: options(all.map((a) => a.action)) }, { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" }]} />
      <Panel flush>
        <DataTable key={JSON.stringify(q)} caption="Activity log" pageSize={50} columns={[{ key: "at", header: "When (IST)" }, { key: "user", header: "Person" }, { key: "role", header: "Role", wide: true }, { key: "module", header: "Module", wide: true }, { key: "action", header: "Action", wide: true }, { key: "message", header: "Details" }]}
          rows={rows.slice(0, LIMIT).map((a) => ({ id: a.id, values: { at: a.at }, cells: { at: <span className="whitespace-nowrap max-md:whitespace-normal">{fmtDateTime(a.at)}</span>, user: a.userName, role: a.role, module: a.module, action: a.action, message: a.message } }))} empty={<EmptyState title="No entries match" body="Clear a filter or widen the dates." />} />
      </Panel>
    </>
  );
}
