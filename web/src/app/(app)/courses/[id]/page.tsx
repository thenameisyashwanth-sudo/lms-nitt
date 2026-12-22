import { notFound } from "next/navigation";
import { DataTable } from "@/components/lms/data-table";
import { Downloads } from "@/components/lms/downloads";
import { attempt } from "@/components/lms/integrated";
import { Details, EmptyState, ErrorState, PageHeader, Panel, Status, StatusOf, TextLink } from "@/components/lms/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { today } from "@/lib/clock";
import { addDays, fmtDate } from "@/lib/dates";
import { campus } from "@/lib/integrations";
import { can } from "@/lib/permissions";
import { hasRole, myOfferings, requireAccess } from "@/lib/session";

export const metadata = { title: "Course" };

export default async function Course({ params }: PageProps<"/courses/[id]">) {
  const v = await requireAccess("courses");
  const id = decodeURIComponent((await params).id);
  const staff = !hasRole(v, "STUDENT");
  const loaded = await attempt(async () => {
    if (!(await myOfferings(v)).some((o) => o.id === id)) return null;
    return { course: await campus.getOffering(id), roster: staff ? await campus.getRoster(id) : [] };
  });
  const crumbs = [{ label: "Courses", href: "/courses" }];
  if (loaded.error) return <><PageHeader title="Course" crumbs={crumbs} /><Panel><ErrorState system="Common database" /></Panel></>;
  const c = loaded.data?.course;
  if (!c) notFound();
  const day = today();
  return (
    <>
      <PageHeader title={`${c.code} ${c.name}`} crumbs={crumbs} source="Common database" description={`${c.classLabel}. ${c.semesterLabel}.`} actions={can(v, "courseMaterial", "read") && <TextLink href={`/materials?course=${c.code}`}>Learning materials</TextLink>} />
      <Panel className="mb-5"><Details columns={3} items={[["Faculty", c.facultyName], ["Credits", c.credits], ["Type", c.type]]} /></Panel>
      <Tabs defaultValue="syllabus">
        <TabsList className="mb-3 h-auto max-w-full flex-wrap justify-start"><TabsTrigger value="syllabus">Syllabus</TabsTrigger><TabsTrigger value="plan">Course plan</TabsTrigger><TabsTrigger value="log">Course log</TabsTrigger>{staff && <TabsTrigger value="students">Students</TabsTrigger>}</TabsList>
        <TabsContent value="syllabus">
          <Panel title="Syllabus" action={<Downloads kind="syllabus" formats={["pdf"]} params={{ id }} />}>
            <p className="max-w-prose text-sm">{c.objectives}</p>
            <ol className="mt-4 divide-y">{c.syllabus.map((u) => <li key={u.unit} className="grid gap-x-5 gap-y-1 py-3.5 text-sm sm:grid-cols-[4rem_1fr_5rem]"><span className="text-muted-foreground">Unit {u.unit}</span><span><span className="font-medium">{u.title}</span><span className="mt-0.5 block text-muted-foreground">{u.topics}</span></span><span className="text-muted-foreground sm:text-right">{u.hours} hours</span></li>)}</ol>
            <h3 className="mt-3 text-sm font-semibold">Books</h3><ul className="mt-1.5 list-disc pl-5 text-sm text-muted-foreground">{c.textbooks.map((t) => <li key={t}>{t}</li>)}</ul>
          </Panel>
        </TabsContent>
        <TabsContent value="plan">
          <Panel title="Course plan" flush action={<Downloads kind="course-plan" formats={["pdf", "xlsx"]} params={{ id }} />}>
            <DataTable caption="Course plan" columns={[{ key: "week", header: "Week" }, { key: "date", header: "Starts" }, { key: "topic", header: "Topic" }, { key: "unit", header: "Unit", wide: true }, { key: "note", header: "Assessment" }]} rows={c.coursePlan.map((w) => ({ id: String(w.week), values: { week: w.week, date: w.startDate, note: w.assessment ?? "" }, cells: { week: w.week, date: <span className="whitespace-nowrap">{fmtDate(w.startDate)}</span>, topic: <>{w.topic} {w.startDate <= day && day < addDays(w.startDate, 7) && <Status tone="brass">This week</Status>}</>, unit: w.unit, note: w.assessment } }))} />
          </Panel>
        </TabsContent>
        <TabsContent value="log">
          <Panel title="Day-by-day course log" flush>
            <DataTable caption="Course log" search="Search the log" columns={[{ key: "date", header: "Date" }, { key: "hour", header: "Hour", wide: true }, { key: "topic", header: "Topic covered" }, { key: "status", header: "Class" }]} rows={c.courseLog.map((l, i) => ({ id: String(i), values: { date: l.date, status: l.status }, cells: { date: <span className="whitespace-nowrap">{fmtDate(l.date)}</span>, hour: l.hour, topic: l.topic, status: <StatusOf value={l.status} /> } }))} empty={<EmptyState title="No entries yet" body="The log fills up as attendance is taken in the LMS." />} />
          </Panel>
        </TabsContent>
        {staff && <TabsContent value="students"><Panel title={`Students (${loaded.data!.roster.length})`} flush><DataTable caption="Students" search="Search by name or number" pageSize={60} columns={[{ key: "roll", header: "Roll number" }, { key: "reg", header: "Register number", wide: true }, { key: "name", header: "Name" }]} rows={loaded.data!.roster.map((s) => ({ id: s.rollNo, cells: { roll: s.rollNo, reg: s.registerNo, name: s.name } }))} empty={<EmptyState title="No students on this course" />} /></Panel></TabsContent>}
      </Tabs>
    </>
  );
}
