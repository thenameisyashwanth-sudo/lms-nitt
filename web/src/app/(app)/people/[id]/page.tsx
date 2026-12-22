import { notFound } from "next/navigation";
import { Details, PageHeader, Panel } from "@/components/lms/page";
import { campus } from "@/lib/integrations";
import { hasRole, myOfferings, requireViewer } from "@/lib/session";

export const metadata = { title: "Person" };

/** Directory card. Faculty are visible in their department; students only to staff who teach or head them. */
export default async function Person({ params }: PageProps<"/people/[id]">) {
  const v = await requireViewer();
  const { id } = await params;
  const wide = hasRole(v, "DEAN") || hasRole(v, "SUPER_USER");
  const f = await campus.getFaculty(id);
  if (f && (wide || f.departmentId === v.departmentId)) {
    return <><PageHeader title={f.name} description={`${f.designation}, ${f.departmentId}`} /><Panel title="Contact" source="Common database"><Details columns={3} items={[["Email", f.email], ["Cabin", f.cabin], ["Office hours", f.officeHours], ["Phone", f.phone], ["Specialisation", f.specialisation]]} /></Panel></>;
  }
  const s = hasRole(v, "FACULTY") || hasRole(v, "HOD") ? await campus.getStudent(id) : null;
  if (!s || s.departmentId !== v.departmentId) notFound();
  if (!hasRole(v, "HOD") && !(await myOfferings(v)).some((o) => o.current && o.classId === s.classId)) notFound();
  return <><PageHeader title={s.name} description={s.rollNo} /><Panel title="Student" source="Common database"><Details columns={3} items={[["Register number", s.registerNo], ["Department", s.departmentId], ["Semester", s.semester], ["Institute email", s.email]]} /></Panel></>;
}
