import { forbidden } from "next/navigation";
import { Downloads } from "@/components/lms/downloads";
import { IntegratedPanel } from "@/components/lms/integrated";
import { EmptyState, Meter, PageHeader, Status } from "@/components/lms/page";
import { advice } from "@/lib/attendance/advice";
import { fmtDate } from "@/lib/dates";
import { mis, misInLms } from "@/lib/integrations";
import { getSettings } from "@/lib/services/settings";
import { hasRole, requireAccess } from "@/lib/session";

export const metadata = { title: "Attendance" };

export default async function Attendance() {
  const v = await requireAccess("studentAttendance");
  if (!hasRole(v, "STUDENT") || v.programme === "PHD") forbidden();
  const { lowAttendance: low } = await getSettings();
  return (
    <>
      <PageHeader title="Attendance" description={misInLms ? "This is your official attendance." : undefined} actions={misInLms && <Downloads kind="attendance" formats={["pdf", "xlsx"]} />} />
      <IntegratedPanel title="This semester" system="MIS" flush load={() => mis.getAttendance(v.misId ?? "")}>
        {(rows) => rows.length ? (
          <ul className="divide-y">
            {rows.map((r) => { const pct = r.held ? Math.round((r.attended / r.held) * 100) : 100; return (
              <li key={r.offeringId} className="grid items-center gap-x-6 gap-y-2 px-4 py-4 text-sm sm:px-5 md:grid-cols-[1fr_14rem_16rem]">
                <span><span className="font-medium">{r.code} {r.name}</span><span className="block text-muted-foreground">{r.facultyName}. Updated {fmtDate(r.updatedOn)}.</span></span>
                <span><span className="mb-1.5 flex justify-between tabular-nums"><span>{r.attended} of {r.held} classes</span><strong className={pct < low ? "font-semibold text-warning" : "font-semibold"}>{pct}%</strong></span><Meter value={pct} low={low} label={`${r.code} attendance`} /></span>
                <span className="text-muted-foreground">{pct < low && <Status tone="warning">Below {low}%</Status>} {advice(r.held, r.attended, low)}</span>
              </li>
            ); })}
          </ul>
        ) : <EmptyState title="No attendance yet" body="It appears after your faculty update MIS." />}
      </IntegratedPanel>
    </>
  );
}
