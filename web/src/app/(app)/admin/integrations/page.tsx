import { Details, PageHeader, Panel, Status } from "@/components/lms/page";
import { RetryButton } from "@/components/lms/retry-button";
import { fmtDateTime } from "@/lib/dates";
import { campus, integrationModes, mis, phd, portals, timetable } from "@/lib/integrations";
import { checkHealth } from "@/lib/services/health";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Integration status" };

const MODES = { mock: "Mock data", database: "Common database", http: "Live over HTTP", portal: "Website link only" };
const SYSTEMS = [
  { name: "Common database", adapter: campus, mode: integrationModes.campus, env: "CAMPUS", portal: null, use: "Students, faculty, classes, courses" },
  { name: "Timetable", adapter: timetable, mode: integrationModes.timetable, env: "TIMETABLE", portal: portals.timetable, use: "Class and faculty timetables, approvals, moved days" },
  { name: "PhD system", adapter: phd, mode: integrationModes.phd, env: "PHD", portal: portals.phd, use: "Stages, milestones and committees of PhD scholars" },
  { name: "MIS", adapter: mis, mode: integrationModes.mis, env: "MIS", portal: portals.mis, use: "Marks, official attendance, project reviews" },
];

export default async function Integrations() {
  await requireAccess("integrations");
  const checks = await Promise.all(SYSTEMS.map((s) => checkHealth(s.adapter)));
  return (
    <>
      <PageHeader title="Integration status" description="Checked live each time you open this page." actions={<RetryButton />} />
      <div className="space-y-5">
        {SYSTEMS.map((s, i) => (
          <Panel key={s.name} title={s.name} action={s.mode === "portal" ? <Status>Not connected</Status> : <Status tone={checks[i].ok ? "success" : "danger"}>{checks[i].ok ? "Responding" : "Not responding"}</Status>}>
            <Details columns={3} items={[["Mode", MODES[s.mode as keyof typeof MODES]], ["Last contact", fmtDateTime(checks[i].checkedAt)], ["Answer", `${checks[i].message}${checks[i].ms !== null && s.mode === "http" ? ` (${checks[i].ms} ms)` : ""}`], ["Used for", s.use], ["Website", s.portal ? <a key="w" href={s.portal} target="_blank" rel="noreferrer" className="break-all text-primary underline underline-offset-4">{s.portal}</a> : s.name === "Common database" ? "None" : `Set ${s.env}_PORTAL_URL to link to it`], ["How to switch", `Set ${s.env}_MODE on the server, then restart`]]} />
          </Panel>
        ))}
      </div>
    </>
  );
}
