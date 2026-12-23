import { AllotmentTable } from "./table";
import { DataTable } from "@/components/lms/data-table";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, Figures, PageHeader, Panel } from "@/components/lms/page";
import { cleanParams } from "@/lib/exports/reports";
import { campus } from "@/lib/integrations";
import { can } from "@/lib/permissions";
import { hasRole, requireAccess } from "@/lib/session";
import { forbidden } from "next/navigation";

export const metadata = { title: "Guide allotment" };
const LABEL = { BTECH: "BTech", MTECH: "MTech", PHD: "PhD" };

export default async function GuideAllotment({ searchParams }: PageProps<"/guide-allotment">) {
  const v = await requireAccess("guideAllotment");
  if (hasRole(v, "STUDENT")) forbidden();
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const dean = can(v, "guideAllotment", "write", "PHD");
  const write = can(v, "guideAllotment", "write");
  const title = !write ? "My project students" : dean ? "PhD guide allotment" : "Guide and project allotment";
  const loaded = await attempt(async () => ({
    all: !write ? await campus.listAllotments({ guideId: v.misId ?? "none" }) : dean ? await campus.listAllotments({ programme: "PHD" }) : (await campus.listAllotments({ departmentId: v.departmentId ?? "none" })).filter((a) => a.programme !== "PHD"),
    faculty: write ? await campus.listFaculty(dean ? undefined : v.departmentId ?? "none") : [],
  }));
  const head = <PageHeader title={title} source="Common database" description={!write ? "Students who have you as guide." : dean ? "Allot a guide to a PhD scholar. The PhD system sees the change." : "BTech and MTech students in the project phase. PhD guides are allotted by the Dean."} />;
  if (loaded.error) return <>{head}<Panel><ErrorState system="Common database" /></Panel></>;
  const { all, faculty } = loaded.data;
  if (!write) return <>{head}<Panel flush><DataTable caption={title} search="Search students" columns={[{ key: "name", header: "Student" }, { key: "roll", header: "Roll number" }, { key: "programme", header: "Programme" }, { key: "project", header: "Project", wide: true }]} rows={all.map((a) => ({ id: a.rollNo, cells: { name: a.studentName, roll: a.rollNo, programme: LABEL[a.programme], project: a.projectTitle } }))} empty={<EmptyState title="No students allotted to you" body="Students appear here once your HOD or the Dean allots them." />} /></Panel></>;
  const list = all.filter((a) => (!q.programme || a.programme === q.programme) && (!q.department || a.departmentId === q.department) && (!q.guide || a.guideId === q.guide) && (!q.status || (q.status === "waiting") === !a.guideId));
  const departments = [...new Set(all.map((a) => a.departmentId))];
  return (
    <>
      {head}
      <div className="mb-5"><Figures items={[{ label: "Students", value: all.length }, { label: "With a guide", value: all.filter((a) => a.guideId).length }, { label: "Waiting for a guide", value: all.filter((a) => !a.guideId).length, tone: all.some((a) => !a.guideId) ? "warning" : undefined }]} /></div>
      <Filters className="mb-5" fields={[
        { name: "status", label: "Status", type: "select", options: [{ value: "waiting", label: "Waiting for a guide" }, { value: "allotted", label: "With a guide" }] },
        dean ? { name: "department", label: "Department", type: "select", options: departments.map((d) => ({ value: d, label: d })) } : { name: "programme", label: "Programme", type: "select", options: [{ value: "BTECH", label: "BTech" }, { value: "MTECH", label: "MTech" }] },
        { name: "guide", label: "Guide", type: "select", options: faculty.filter((f) => departments.includes(f.departmentId)).map((f) => ({ value: f.id, label: f.name })) },
      ]} />
      <AllotmentTable rows={list} faculty={faculty.map(({ id, name, departmentId, specialisation }) => ({ id, name, departmentId, specialisation, load: all.filter((a) => a.guideId === id).length }))} />
    </>
  );
}
