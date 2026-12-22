import Link from "next/link";
import { DraftNote } from "@/components/lms/draft-note";
import { Filters } from "@/components/lms/filters";
import { IntegratedPanel } from "@/components/lms/integrated";
import { EmptyState, PageHeader, StatusOf, TextLink } from "@/components/lms/page";
import { Button } from "@/components/ui/button";
import { nowIst, today } from "@/lib/clock";
import { fmtLongDate, isIsoDate } from "@/lib/dates";
import { timetable } from "@/lib/integrations";
import { editWindow } from "@/lib/services/attendance";
import { requireAccess } from "@/lib/session";
import { cn } from "@/lib/utils";
import { sessionKey } from "@/lib/sessions-view";
import { store } from "@/lib/store";

export const metadata = { title: "Attendance assistant" };

export default async function AttendanceAssistant({ searchParams }: PageProps<"/attendance-assistant">) {
  const v = await requireAccess("studentAttendance", "write");
  const { date: asked } = await searchParams;
  const date = isIsoDate(asked) ? asked : today();
  const window = await editWindow(date);
  const drafts = new Map((await store.attendanceDraft.find({ facultyId: v.misId ?? "", date })).map((d) => [d.id, d]));
  const { time } = nowIst();
  const isNow = (s: { start: string; end: string }) => date === today() && s.start <= time && time < s.end;
  return (
    <>
      <PageHeader title="Attendance assistant" description="Mark attendance in class now, and enter it in MIS later in one go." actions={<TextLink href="/pending-mis">Pending MIS updates</TextLink>} />
      <DraftNote />
      <Filters className="mb-5" fields={[{ name: "date", label: "Class date", type: "date", fallback: today() }]} />
      <IntegratedPanel title={fmtLongDate(date)} system="Timetable" flush load={() => timetable.getSessions({ scope: "faculty", id: v.misId ?? "" }, date)}>
        {(list) => list.length ? (
          <ul className="divide-y">
            {list.map((s) => {
              const d = drafts.get(sessionKey(s));
              return (
                <li key={sessionKey(s)} className={cn("flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-4 sm:px-5", isNow(s) && "bg-sidebar-active/50")}>
                  <span className="w-28 text-sm font-medium tabular-nums">{s.start} to {s.end}{isNow(s) && <span className="mt-1 block w-fit rounded-sm bg-brass-line px-1.5 text-xs font-semibold text-[#1c1a19]">Now</span>}</span>
                  <span className="min-w-52 flex-1"><span className="block font-medium">{s.code} {s.name}</span><span className="block text-sm text-muted-foreground">{s.classLabel}, {s.room}</span></span>
                  {d && <span className="flex items-center gap-3 text-sm"><span className="tabular-nums">{d.absentees.length} absent of {d.total}</span><StatusOf value={d.status} /></span>}
                  {(d || window.open) && <Button asChild variant={!d && window.open && isNow(s) ? "default" : "outline"}><Link href={`/attendance-assistant/${sessionKey(s)}`}>{d ? (window.open && d.status === "Not yet in MIS" ? "Edit" : "View") : "Take attendance"}</Link></Button>}
                </li>
              );
            })}
          </ul>
        ) : <EmptyState title="No classes on this date" body="Choose another date, or open your timetable." action={{ label: "Open timetable", href: "/timetable" }} />}
      </IntegratedPanel>
      {!window.open && <p className="mt-3 text-sm text-muted-foreground">{window.reason}</p>}
    </>
  );
}
