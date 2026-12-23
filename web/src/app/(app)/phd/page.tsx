import { forbidden } from "next/navigation";
import { PortalLink } from "@/components/lms/portal-link";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, PageHeader, Panel, StatusOf } from "@/components/lms/page";
import { fmtDate } from "@/lib/dates";
import { phd, portals } from "@/lib/integrations";
import { getStudentRecord, hasRole, requireViewer } from "@/lib/session";

export const metadata = { title: "PhD workspace" };

export default async function PhdWorkspace() {
  const v = await requireViewer();
  if (!hasRole(v, "STUDENT") || (v.programme !== "PHD" && (await attempt(() => getStudentRecord(v.misId ?? ""))).data?.programme !== "PHD")) forbidden();
  const loaded = await attempt(() => phd.getWorkspace(v.misId ?? ""));
  return (
    <>
      <PageHeader title="PhD workspace" source="PhD system" actions={<PortalLink href={portals.phd} label="Open the PhD system" />} />
      {loaded.error ? <Panel><ErrorState system="PhD system" /></Panel> : loaded.data.mode === "page" ? (
        // allow-same-origin is needed for the PhD system's own session. Its pages must be on another origin in production.
        <iframe src={loaded.data.url} title="PhD workspace, provided by the PhD system" className="h-[calc(100dvh-13rem)] min-h-120 w-full rounded-xl shadow-panel border bg-white" sandbox="allow-scripts allow-forms allow-same-origin allow-downloads allow-popups" referrerPolicy="strict-origin" />
      ) : (
        <Panel title={loaded.data.stage} flush>{!loaded.data.milestones.length && <EmptyState title="No milestones yet" body="They appear here once the PhD section records them." />}<ol className="divide-y">{loaded.data.milestones.map((m) => <li key={m.name} className="flex justify-between gap-3 px-4 py-3 text-sm sm:px-5"><span className="font-medium">{m.name}</span><span className="flex shrink-0 items-start gap-3 whitespace-nowrap">{m.date && fmtDate(m.date)}<StatusOf value={m.status} /></span></li>)}</ol></Panel>
      )}
    </>
  );
}
