import { Details, PageHeader, Panel, Status } from "@/components/lms/page";
import { RetryButton } from "@/components/lms/retry-button";
import { fmtDateTime } from "@/lib/dates";
import { integrationModes, mis, phd, timetable } from "@/lib/integrations";
import { checkHealth } from "@/lib/services/health";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Integration status" };

const SYSTEMS = [
  { name: "MIS", adapter: mis, mode: integrationModes.mis, env: "MIS", use: "Profiles, courses, marks, official attendance, guide allotments" },
  { name: "Timetable", adapter: timetable, mode: integrationModes.timetable, env: "TIMETABLE", use: "Class and faculty timetables, approvals, moved days" },
  { name: "PhD system", adapter: phd, mode: integrationModes.phd, env: "PHD", use: "The PhD workspace, shown as an embedded page" },
];

export default async function Integrations() {
  await requireAccess("integrations");
  const checks = await Promise.all(SYSTEMS.map((s) => checkHealth(s.adapter)));
  return (
    <>
      <PageHeader title="Integration status" description="Checked live each time you open this page." actions={<RetryButton />} />
      <div className="space-y-5">
        {SYSTEMS.map((s, i) => (
          <Panel key={s.name} title={s.name} action={<Status tone={checks[i].ok ? "success" : "danger"}>{checks[i].ok ? "Responding" : "Not responding"}</Status>}>
            <Details columns={3} items={[["Mode", s.mode === "mock" ? "Mock data" : "Live over HTTP"], ["Last contact", fmtDateTime(checks[i].checkedAt)], ["Answer", `${checks[i].message}${checks[i].ms !== null && s.mode === "http" ? ` (${checks[i].ms} ms)` : ""}`], ["Used for", s.use], ["How to switch", `Set ${s.env}_MODE and ${s.env}_BASE_URL on the server, then restart`]]} />
          </Panel>
        ))}
      </div>
    </>
  );
}
