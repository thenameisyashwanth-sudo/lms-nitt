import { IntegratedPanel } from "@/components/lms/integrated";
import { Details, EmptyState, PageHeader, Panel } from "@/components/lms/page";
import { campus } from "@/lib/integrations";
import { getPhoto } from "@/lib/services/photo";
import { ROLE_LABEL, getStudentRecord, hasRole, requireViewer } from "@/lib/session";

import { PhotoForm } from "./photo-form";

export const metadata = { title: "My profile" };

export default async function Profile() {
  const v = await requireViewer();
  return (
    <>
      <PageHeader title="My profile" description={v.misId ? "To correct anything here, contact the academic office." : undefined} />
      <div className="space-y-5">
        <Panel title="Photo"><PhotoForm name={v.name} {...await getPhoto(v)} /></Panel>
        <Panel title="LMS account"><Details columns={3} items={[["Name", v.name], ["Institute email", v.email], ["Roles", v.roles.map((r) => ROLE_LABEL[r]).join(", ")]]} /></Panel>
        {hasRole(v, "STUDENT") && (
          <IntegratedPanel title="Student record" system="Common database" load={() => getStudentRecord(v.misId ?? "")}>
            {(s) => s ? <Details columns={3} items={[["Roll number", s.rollNo], ["Register number", s.registerNo], ["Programme", { BTECH: "BTech", MTECH: "MTech", PHD: "PhD" }[s.programme]], ["Department", s.departmentId], ["Semester", s.semester], ["Joined in", s.batch]]} /> : <EmptyState title="We have no record for you yet" body="Contact the academic office with your roll number." />}
          </IntegratedPanel>
        )}
        {(hasRole(v, "FACULTY") || hasRole(v, "HOD")) && v.misId && (
          <IntegratedPanel title="Faculty record" system="Common database" load={() => campus.getFaculty(v.misId!)}>
            {(f) => f ? <Details columns={3} items={[["Faculty id", f.id], ["Designation", f.designation], ["Department", f.departmentId], ["Cabin", f.cabin], ["Phone", f.phone], ["Office hours", f.officeHours], ["Specialisation", f.specialisation]]} /> : <EmptyState title="We have no record for you yet" />}
          </IntegratedPanel>
        )}
      </div>
    </>
  );
}
