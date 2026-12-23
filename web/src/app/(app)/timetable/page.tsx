import { notFound } from "next/navigation";
import { attempt } from "@/components/lms/integrated";
import { Downloads } from "@/components/lms/downloads";
import { Filters } from "@/components/lms/filters";
import { PortalLink } from "@/components/lms/portal-link";
import { EmptyState, ErrorState, PageHeader, Panel, TextLink } from "@/components/lms/page";
import { TimetableGrid } from "@/components/lms/timetable-grid";
import { classOf, describeChange } from "@/lib/class-changes";
import { upcomingChanges } from "@/lib/services/class-changes";
import { today } from "@/lib/clock";
import { fmtDate, weekday } from "@/lib/dates";
import { campus, portals, timetable } from "@/lib/integrations";
import type { TimetableTarget } from "@/lib/integrations/timetable/types";
import { canSeeTimetable } from "@/lib/exports/reports";
import { hasRole, myTimetable, requireAccess } from "@/lib/session";
import { forbidden } from "next/navigation";

export const metadata = { title: "Timetable" };
const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : undefined);

export default async function TimetablePage({ searchParams }: PageProps<"/timetable">) {
  const v = await requireAccess("timetable");
  const q = await searchParams;
  const browse = hasRole(v, "DEAN") || hasRole(v, "SUPER_USER");
  const id = one(q.id) ?? one(q.class);
  const scope = one(q.scope) === "faculty" ? "faculty" : "class";
  const target: TimetableTarget | null = id ? { scope, id } : browse ? null : await myTimetable(v);
  if (target && !(await canSeeTimetable(v, target))) forbidden();

  const loaded = await attempt(async () => ({
    classes: browse ? await campus.listClasses(one(q.department)) : [], departments: browse ? await campus.listDepartments() : [],
    current: target && (await timetable.getTimetable(target)),
  }));
  const changes = target ? await upcomingChanges(target, today()) : [];
  const header = (actions?: React.ReactNode) => <PageHeader title="Timetable" source="Timetable" description={loaded.data?.current ? `${loaded.data.current.title}. In force from ${fmtDate(loaded.data.current.version.effectiveFrom)}.` : undefined} actions={<>{actions}<PortalLink href={portals.timetable} label="Open the Timetable app" /></>} />;
  if (loaded.error) return <>{header()}<Panel><ErrorState system="Timetable" /></Panel></>;
  const { current, classes, departments } = loaded.data;
  if (target && id && !current) notFound();
  const link = target ? `?${new URLSearchParams({ scope: target.scope, id: target.id })}` : "";
  const params = target ? { scope: target.scope, id: target.id } : {};
  return (
    <>
      {header(current && <Downloads kind="timetable" formats={["pdf", "png"]} params={params} />)}
      {browse && <Filters className="mb-5" fields={[{ name: "department", label: "Department", type: "select", options: departments.map((d) => ({ value: d.id, label: d.name })) }, { name: "class", label: "Class", type: "select", allLabel: "Choose a class", options: classes.map((c) => ({ value: c.id, label: c.label })) }]} />}
      {current ? (
        <>
          {changes.length > 0 && <Panel title="Changes to single classes" flush className="mb-5"><ul className="divide-y">{changes.map((c) => <li key={c.id} className="px-4 py-3 text-sm sm:px-5"><span className="font-medium">{classOf(c)}</span><span className="block">{describeChange(c)}</span><span className="block text-muted-foreground">{c.classLabel}. {c.reason}.</span></li>)}</ul></Panel>}
          <Panel flush><TimetableGrid data={current} today={weekday(today())} /></Panel>
          <p className="no-print mt-4 text-right"><TextLink href={`/timetable/previous${link}`}>Previous timetables</TextLink></p>
        </>
      ) : <Panel><EmptyState title={browse ? "Choose a class" : "No timetable yet"} body={browse ? "Pick a department and a class above to see its timetable." : "Your timetable appears here once your department publishes it."} /></Panel>}
    </>
  );
}
