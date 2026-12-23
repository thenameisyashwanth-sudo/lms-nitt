import { attempt } from "@/components/lms/integrated";
import { DataTable } from "@/components/lms/data-table";
import { Downloads } from "@/components/lms/downloads";
import { Filters, type FilterField } from "@/components/lms/filters";
import { EmptyState, ErrorState, PageHeader, Panel } from "@/components/lms/page";
import { buildReport, cleanParams, type ReportKind } from "@/lib/exports/reports";
import { campus, misInLms } from "@/lib/integrations";
import { can } from "@/lib/permissions";
import { hasRole, myOfferings, requireViewer } from "@/lib/session";
import { EVENT_TYPES } from "@/lib/store";

export const metadata = { title: "Reports" };

export default async function Reports({ searchParams }: PageProps<"/reports">) {
  const v = await requireViewer();
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const student = hasRole(v, "STUDENT"), faculty = hasRole(v, "FACULTY"), hod = hasRole(v, "HOD");
  const phd = student && v.programme === "PHD";
  const kinds: { value: ReportKind; label: string }[] = [
    ...(can(v, "studentAttendance", "read") && !phd && (faculty || misInLms) ? [{ value: "attendance" as const, label: "Attendance" }] : []), { value: "calendar", label: "Academic calendar" },
    ...(phd ? [] : [{ value: "timetable" as const, label: "Timetable" }]), ...(can(v, "facultyAttendance", "read") ? [{ value: "faculty-attendance" as const, label: "Faculty attendance" }] : []),
  ];
  const kind = kinds.find((k) => k.value === q.report)?.value ?? kinds[0].value;
  const loaded = await attempt(async () => {
    const offerings = student || faculty ? (await myOfferings(v)).filter((o) => o.current) : [];
    const classes = !student && !faculty && (hod || kind === "timetable") ? await campus.listClasses(hod ? v.departmentId ?? "none" : undefined) : [];
    // Dean, HOD and super user pick a class; students and faculty have their own timetable.
    const params = kind === "timetable" && classes.length ? { ...q, scope: "class", id: q.class } : q;
    const needsClass = kind === "timetable" && classes.length > 0 && !classes.some((c) => c.id === q.class);
    return { offerings, classes, params, report: needsClass ? null : await buildReport(v, kind, params) };
  });
  const dates: FilterField[] = [{ name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" }];
  const classField: FilterField[] = loaded.data?.classes.length ? [{ name: "class", label: "Class", type: "select", allLabel: "Choose a class", options: loaded.data.classes.map((c) => ({ value: c.id, label: c.label })) }] : [];
  const courseField: FilterField = { name: "course", label: "Course", type: "select", options: [...new Set(loaded.data?.offerings.map((o) => o.code))].map((c) => ({ value: c, label: c })) };
  const fields: FilterField[] = kind === "calendar" ? [{ name: "type", label: "Type", type: "select", options: EVENT_TYPES.map((t) => ({ value: t, label: t })) }, ...dates] : kind === "timetable" ? classField : kind === "attendance" ? (student ? [courseField] : faculty ? [courseField, ...dates] : classField) : [...(faculty ? [courseField] : []), ...dates];
  const report = loaded.data?.report;
  return (
    <>
      <PageHeader title="Reports" description="View a report here, or download it with the institute header." actions={report && <Downloads kind={kind} formats={["pdf", "xlsx"]} params={loaded.data!.params} />} />
      <Filters className="mb-5" fields={[{ name: "report", label: "Report", type: "select", allLabel: kinds[0].label, options: kinds.slice(1) }, ...fields]} />
      {loaded.error ? <Panel><ErrorState system={loaded.error.system} /></Panel> : !report ? <Panel><EmptyState title="Choose a class" body="Pick a class above to see its timetable." /></Panel> : (
        <Panel title={report.title} flush>
          <p className="border-b px-4 py-2.5 text-sm text-muted-foreground sm:px-5">{report.subtitle}</p>
          <DataTable key={JSON.stringify(q)} caption={report.title} columns={report.sections[0].columns.map((c, i) => ({ key: String(i), header: c, sortable: kind !== "timetable", className: "whitespace-pre-line min-w-24", align: typeof report.sections[0].rows[0]?.[i] === "number" ? "right" as const : undefined }))} rows={report.sections[0].rows.map((r, i) => ({ id: String(i), cells: Object.fromEntries(r.map((c, j) => [String(j), c])) }))} empty={<EmptyState title="No entries match" body="Try a wider date range or clear the filters." />} />
        </Panel>
      )}
    </>
  );
}
