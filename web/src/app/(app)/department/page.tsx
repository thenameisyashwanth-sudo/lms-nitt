import Link from "next/link";
import { DataTable } from "@/components/lms/data-table";
import { attempt } from "@/components/lms/integrated";
import { ErrorState, Figures, PageHeader, Panel, TextLink } from "@/components/lms/page";
import { campus, mis, misInLms, portals, timetable } from "@/lib/integrations";
import { getSettings } from "@/lib/services/settings";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Department overview" };

export default async function Department() {
  const v = await requireAccess("departmentOverview");
  const dept = v.departmentId ?? "none";
  const { lowAttendance } = await getSettings();
  const loaded = await attempt(async () => {
    const [departments, stats, faculty, offerings, classes] = await Promise.all([campus.listDepartments(), campus.listDepartmentStats(), campus.listFaculty(dept), campus.listOfferings({ departmentId: dept }), campus.listClasses(dept)]);
    const loads = await Promise.all(faculty.map(async (f) => (await timetable.getTimetable({ scope: "faculty", id: f.id }))?.entries.length ?? 0));
    const attendance = await misInLms ? await Promise.all(classes.map((c) => mis.getClassAttendance(c.id, lowAttendance))) : [];
    return { name: departments.find((d) => d.id === dept)?.name ?? dept, stats: stats.find((s) => s.departmentId === dept), faculty, loads, current: offerings.filter((o) => o.current), classes, attendance };
  });
  if (loaded.error) return <><PageHeader title="Department overview" /><Panel><ErrorState system={loaded.error.system} /></Panel></>;
  const { name, stats, faculty, loads, current, classes, attendance } = loaded.data;
  return (
    <>
      <PageHeader title={name} description="Read only. Figures come from the common database and the Timetable system." source="Common database" />
      {stats && <div className="mb-5"><Figures items={[{ label: "Faculty", value: stats.faculty }, { label: "BTech students", value: stats.btech }, { label: "MTech students", value: stats.mtech }, { label: "PhD scholars", value: stats.phd }, { label: "Courses this semester", value: current.length, href: "/courses" }]} /></div>}
      <div className="space-y-5">
        <Panel title="Faculty and teaching load" flush>
          <DataTable caption="Faculty and teaching load" columns={[{ key: "name", header: "Name" }, { key: "role", header: "Designation", wide: true }, { key: "courses", header: "Courses", align: "right" }, { key: "hours", header: "Hours a week", align: "right" }, { key: "tt", header: "", sortable: false, wide: true }]}
            rows={faculty.map((f, i) => ({ id: f.id, values: { name: f.name }, cells: { name: <Link href={`/people/${f.id}`} className="font-medium hover:underline">{f.name}</Link>, role: f.designation, courses: current.filter((o) => o.facultyId === f.id).length, hours: loads[i], tt: <TextLink href={`/timetable?scope=faculty&id=${f.id}`}>Timetable</TextLink> } }))} />
        </Panel>
        <Panel title={misInLms ? "Batches and attendance" : "Batches"} flush action={misInLms ? <TextLink href="/reports?report=attendance">Attendance report</TextLink> : <a href={portals.mis} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">Attendance in MIS<span className="sr-only"> (opens in a new tab)</span></a>}>
          <DataTable caption="Batches" columns={[{ key: "class", header: "Class" }, { key: "strength", header: "Students", align: "right" }, ...(misInLms ? [{ key: "avg", header: "Average", align: "right" as const }, { key: "low", header: `Below ${lowAttendance}%`, align: "right" as const }] : [])]}
            rows={classes.map((c, i) => { if (!misInLms) return { id: c.id, cells: { class: c.label, strength: c.strength } }; const held = attendance[i].reduce((t, r) => t + r.held, 0); const avg = held ? Math.round((attendance[i].reduce((t, r) => t + r.attended, 0) / held) * 100) : 0; return { id: c.id, values: { avg }, cells: { class: c.label, strength: c.strength, avg: `${avg}%`, low: attendance[i].filter((r) => r.coursesBelow.length).length } }; })} />
        </Panel>
      </div>
    </>
  );
}
