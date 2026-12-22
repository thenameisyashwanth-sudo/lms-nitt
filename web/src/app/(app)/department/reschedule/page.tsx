import { RescheduleForm } from "./form";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, PageHeader, Panel } from "@/components/lms/page";
import { today } from "@/lib/clock";
import { fmtDateTime, fmtLongDate } from "@/lib/dates";
import { timetable } from "@/lib/integrations";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Reschedule a working day" };

export default async function Reschedule() {
  const v = await requireAccess("timetable", "write");
  const past = await attempt(() => timetable.listReschedules(v.departmentId ?? "none"));
  return (
    <>
      <PageHeader title="Reschedule a working day" source="Timetable" description="Move one day’s classes to another date, for example when a Friday becomes a holiday and its classes run on Sunday." />
      <div className="space-y-5">
        <RescheduleForm today={today()} />
        <Panel title="Moved days" flush>
          {past.error ? <ErrorState system="Timetable" /> : past.data.length ? <ul className="divide-y">{past.data.map((r) => <li key={r.id} className="px-4 py-3 text-sm sm:px-5"><span className="font-medium">{fmtLongDate(r.sourceDate)} moved to {fmtLongDate(r.targetDate)}</span><span className="block text-muted-foreground">{r.reason}. {r.createdBy}, {fmtDateTime(r.createdAt)}.</span></li>)}</ul> : <EmptyState title="No days moved yet" />}
        </Panel>
      </div>
    </>
  );
}
