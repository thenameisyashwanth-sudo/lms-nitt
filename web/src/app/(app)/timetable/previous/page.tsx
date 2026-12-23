import { forbidden } from "next/navigation";
import { Downloads } from "@/components/lms/downloads";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, PageHeader, Panel, TextLink } from "@/components/lms/page";
import { TimetableGrid } from "@/components/lms/timetable-grid";
import { fmtDate, fmtRange } from "@/lib/dates";
import { cleanParams, canSeeTimetable } from "@/lib/exports/reports";
import { timetable } from "@/lib/integrations";
import type { TimetableTarget } from "@/lib/integrations/timetable/types";
import { myTimetable, requireAccess } from "@/lib/session";

export const metadata = { title: "Previous timetables" };

export default async function PreviousTimetables({ searchParams }: PageProps<"/timetable/previous">) {
  const v = await requireAccess("timetable");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const target: TimetableTarget | null = q.id ? { scope: q.scope === "faculty" ? "faculty" : "class", id: q.id } : await myTimetable(v);
  if (target && !(await canSeeTimetable(v, target))) forbidden();
  const loaded = await attempt(async () => ({ versions: target ? (await timetable.listVersions(target)).filter((x) => !x.current) : [], open: target && q.version ? await timetable.getTimetable(target, q.version) : null }));
  const back = target && q.id ? `/timetable?${new URLSearchParams({ scope: target.scope, id: target.id })}` : "/timetable";
  const head = <PageHeader title="Previous timetables" crumbs={[{ label: "Timetable", href: back }]} source="Timetable" />;
  if (loaded.error) return <>{head}<Panel><ErrorState system="Timetable" /></Panel></>;
  const { versions, open } = loaded.data;
  const list = versions.filter((x) => (!q.year || x.academicYear === q.year) && (!q.semester || x.semesterId === q.semester) && (!q.from || (x.effectiveTo ?? "9999") >= q.from) && (!q.to || x.effectiveFrom <= q.to));
  const href = (version: string) => `/timetable/previous?${new URLSearchParams(Object.entries({ ...q, version }).filter((e): e is [string, string] => !!e[1]))}`;
  return (
    <>
      {head}
      <Filters className="mb-5" fields={[
        { name: "year", label: "Academic year", type: "select", options: [...new Set(versions.map((x) => x.academicYear))].map((y) => ({ value: y, label: y })) },
        { name: "semester", label: "Semester", type: "select", options: [...new Map(versions.map((x) => [x.semesterId, x.semesterLabel]))].map(([value, label]) => ({ value, label })) },
        { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
      ]} />
      {open && target && <Panel flush className="mb-5" title={`${open.version.semesterLabel}, revision ${open.version.revision}`} action={<div className="flex gap-2"><Downloads kind="timetable" formats={["pdf", "png"]} params={{ ...target, version: open.version.id }} /></div>}><TimetableGrid data={open} /></Panel>}
      <Panel title="All versions" flush>
        {list.length ? <ul className="divide-y">{list.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5"><span><span className="font-medium">{x.semesterLabel}, revision {x.revision}</span><span className="block text-muted-foreground">{x.effectiveTo ? fmtRange(x.effectiveFrom, x.effectiveTo) : `From ${fmtDate(x.effectiveFrom)}`}</span></span>{x.id === q.version ? <span className="text-muted-foreground">Open above</span> : <TextLink href={href(x.id)}>View</TextLink>}</li>)}</ul> : <EmptyState title="No earlier versions match" body="Try a wider date range or clear the filters." />}
      </Panel>
    </>
  );
}
