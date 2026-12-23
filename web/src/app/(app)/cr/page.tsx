import { CrSheet } from "./sheet";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, PageHeader, Panel, StatusOf } from "@/components/lms/page";
import { nowIst } from "@/lib/clock";
import { fmtDate, fmtLongDate } from "@/lib/dates";
import { campus, timetable } from "@/lib/integrations";
import { requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Faculty attendance" };

export default async function CrPage() {
  const v = await requireAccess("facultyAttendance", "write");
  const { date, time } = nowIst();
  const classId = v.crClassId ?? "none";
  const loaded = await attempt(async () => ({ sessions: await timetable.getSessions({ scope: "class", id: classId }, date), faculty: await campus.listFaculty(v.departmentId ?? undefined) }));
  const records = await store.crRecord.find({ classId }, { orderBy: "id", desc: true, limit: 60 });
  const header = <PageHeader title="Mark today’s classes" description={`${fmtLongDate(date)}. Faculty and the HOD can read these records.`} source="Timetable" />;
  if (loaded.error) return <>{header}<Panel><ErrorState system={loaded.error.system} /></Panel></>;
  return (
    <>
      {header}
      <Panel flush className="mb-5">
        {loaded.data.sessions.length ? <CrSheet faculty={loaded.data.faculty.map((f) => f.name)} rows={loaded.data.sessions.map((s) => ({ slot: s.slot, offeringId: s.offeringId, start: s.start, end: s.end, code: s.code, name: s.name, faculty: s.facultyName, started: s.start <= time, record: records.find((r) => r.date === date && r.slot === s.slot) ?? null }))} /> : <EmptyState title="No classes today" body="Come back on the next working day." />}
      </Panel>
      <Panel title="Earlier records" flush>
        {records.some((r) => r.date < date) ? <ul className="divide-y">{records.filter((r) => r.date < date).slice(0, 20).map((r) => <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm sm:px-5"><span><span className="font-medium">{r.courseCode}</span> <span className="text-muted-foreground tabular-nums">{fmtDate(r.date)}, {r.startTime}, {r.facultyName}</span>{(r.substituteName || r.remark) && <span className="block text-muted-foreground">{[r.substituteName && `Taken by ${r.substituteName}`, r.remark].filter(Boolean).join(". ")}</span>}</span><StatusOf value={r.status} /></li>)}</ul> : <EmptyState title="No earlier records" />}
      </Panel>
    </>
  );
}
