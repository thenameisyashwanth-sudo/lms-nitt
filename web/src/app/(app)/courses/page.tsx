import Link from "next/link";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, PageHeader, Panel } from "@/components/lms/page";
import { cleanParams } from "@/lib/exports/reports";
import type { Offering } from "@/lib/integrations/campus/types";
import { hasRole, myOfferings, requireAccess } from "@/lib/session";

export const metadata = { title: "Courses" };

function CourseTable({ list, student }: { list: Offering[]; student: boolean }) {
  return (
    <ul className="divide-y">
      {list.map((o) => (
        <li key={o.id} className="relative grid items-center gap-x-5 gap-y-0.5 px-4 py-3 text-sm hover:bg-muted/60 sm:grid-cols-[5.5rem_1fr_15rem_5rem] sm:px-5">
          <span className="font-semibold tabular-nums">{o.code}</span>
          <Link href={`/courses/${o.id}`} className="font-medium after:absolute after:inset-0 hover:underline">{o.name}</Link>
          <span className="text-muted-foreground">{student ? o.facultyName : o.classLabel}</span>
          <span className="text-muted-foreground sm:text-right">{o.credits} credits</span>
        </li>
      ))}
    </ul>
  );
}

/** This semester's courses, opened every day, so each one is a large target. */
function CourseTiles({ list, student }: { list: Offering[]; student: boolean }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {list.map((o) => (
        <li key={o.id} className="relative flex min-h-36 flex-col rounded-xl border bg-card p-5 shadow-panel transition-[transform,box-shadow,border-color] hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lift">
          <span className="text-sm font-semibold text-primary tabular-nums">{o.code}</span>
          <Link href={`/courses/${o.id}`} className="mt-1 font-display text-xl leading-snug font-semibold after:absolute after:inset-0 after:rounded-xl">{o.name}</Link>
          <span className="mt-auto flex justify-between gap-3 pt-4 text-sm text-muted-foreground"><span>{student ? o.facultyName : o.classLabel}</span><span className="shrink-0">{o.credits} credits</span></span>
        </li>
      ))}
    </ul>
  );
}

export default async function Courses({ searchParams }: PageProps<"/courses">) {
  const v = await requireAccess("courses");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const student = hasRole(v, "STUDENT");
  const title = student ? (v.programme === "PHD" ? "Coursework" : "Courses") : hasRole(v, "HOD") ? "Department courses" : "My courses";
  const loaded = await attempt(() => myOfferings(v));
  if (loaded.error) return <><PageHeader title={title} source="Common database" /><Panel><ErrorState system="Common database" /></Panel></>;
  const all = loaded.data;
  const year = (o: Offering) => o.semesterId.split("-").slice(0, 2).join("-");
  const past = all.filter((o) => !o.current && (!q.year || year(o) === q.year) && (!q.semester || o.semesterId === q.semester));
  const old = all.filter((o) => !o.current);
  const current = all.filter((o) => o.current);
  // A department has too many for tiles.
  const tiles = current.length > 0 && !hasRole(v, "HOD");
  return (
    <>
      <PageHeader title={title} source="Common database" />
      {tiles ? <section aria-labelledby="current"><h2 id="current" className="mb-3 font-display text-xl font-semibold">This semester</h2><CourseTiles student={student} list={current} /></section> : <Panel title="This semester" flush>{current.length ? <CourseTable student={student} list={current} /> : <EmptyState title="No courses this semester" body={v.programme === "PHD" ? "If your committee assigns coursework, it appears here." : "Your courses appear here once your registration is recorded."} />}</Panel>}
      {old.length > 0 && (
        <section className="mt-10">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><h2 className="font-display text-xl font-semibold">Past courses</h2><Filters fields={[{ name: "year", label: "Academic year", type: "select", options: [...new Set(old.map(year))].map((y) => ({ value: y, label: y })) }, { name: "semester", label: "Semester", type: "select", options: [...new Map(old.map((o) => [o.semesterId, o.semesterLabel]))].map(([value, label]) => ({ value, label })) }]} /></div>
          <div className="space-y-4">
            {past.length ? [...Map.groupBy(past, (o) => o.semesterLabel)].map(([label, list]) => <Panel key={label} title={label} flush><CourseTable student={student} list={list} /></Panel>) : <Panel><EmptyState title="No past courses match" body="Clear the filters to see all of them." /></Panel>}
          </div>
        </section>
      )}
    </>
  );
}
