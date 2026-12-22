import { forbidden } from "next/navigation";
import { DataTable } from "@/components/lms/data-table";
import { Downloads } from "@/components/lms/downloads";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, Figures, PageHeader, Panel, StatusOf } from "@/components/lms/page";
import { fmtDate } from "@/lib/dates";
import { cleanParams } from "@/lib/exports/reports";
import { campus } from "@/lib/integrations";
import { filterCrRecords } from "@/lib/services/queries";
import { hasRole, requireAccess } from "@/lib/session";
import { CR_STATUSES } from "@/lib/store";

export const metadata = { title: "Faculty attendance" };

export default async function FacultyAttendance({ searchParams }: PageProps<"/faculty-attendance">) {
  const v = await requireAccess("facultyAttendance");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const hod = hasRole(v, "HOD");
  // A Class Representative writes these records on /cr. This overview is for faculty and the HOD.
  if (!hod && !hasRole(v, "FACULTY")) forbidden();
  const [rows, everything, faculty] = await Promise.all([filterCrRecords(v, q), filterCrRecords(v, {}), hod ? attempt(() => campus.listFaculty(v.departmentId ?? "none")) : null]);
  return (
    <>
      <PageHeader title="Faculty attendance" description={hod ? "What Class Representatives recorded for your department." : "What Class Representatives recorded for your classes. To correct one, speak to the CR."} actions={<Downloads kind="faculty-attendance" formats={["pdf", "xlsx"]} params={q} />} />
      <div className="mb-5"><Figures items={CR_STATUSES.map((s) => ({ label: s, value: rows.filter((r) => r.status === s).length, tone: s === "Not taken" && rows.some((r) => r.status === s) ? "warning" as const : undefined }))} /></div>
      <Filters className="mb-5" fields={[
        ...(hod ? [{ name: "faculty", label: "Faculty", type: "select" as const, options: (faculty?.data ?? []).map((f) => ({ value: f.id, label: f.name })) }] : []),
        { name: "course", label: "Course", type: "select", options: [...new Set(everything.map((r) => r.courseCode))].sort().map((c) => ({ value: c, label: c })) }, { name: "status", label: "Status", type: "select", options: CR_STATUSES.map((s) => ({ value: s, label: s })) }, { name: "from", label: "From", type: "date" }, { name: "to", label: "To", type: "date" },
      ]} />
      <Panel flush>
        <DataTable key={JSON.stringify(q)} caption="Faculty attendance records" columns={[{ key: "date", header: "Date" }, { key: "time", header: "Time", wide: true }, { key: "course", header: "Course" }, ...(hod ? [{ key: "faculty", header: "Faculty" }] : []), { key: "class", header: "Class", wide: true }, { key: "status", header: "Status" }, { key: "note", header: "Note", wide: true }]}
          rows={rows.map((r) => ({ id: r.id, values: { date: `${r.date}${r.startTime}`, status: r.status }, cells: { date: <span className="whitespace-nowrap">{fmtDate(r.date)}</span>, time: `${r.startTime} to ${r.endTime}`, course: r.courseCode, faculty: r.facultyName, class: r.classLabel, status: <StatusOf value={r.status} />, note: [r.substituteName && `Taken by ${r.substituteName}`, r.remark].filter(Boolean).join(". ") } }))}
          empty={<EmptyState title="No records match" body="Records appear when a Class Representative marks a class." />} />
      </Panel>
    </>
  );
}
