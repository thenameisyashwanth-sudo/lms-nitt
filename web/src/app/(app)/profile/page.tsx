import { IntegratedPanel } from "@/components/lms/integrated";
import { Details, EmptyState, PageHeader, Panel } from "@/components/lms/page";
import { fmtDate } from "@/lib/dates";
import { mis } from "@/lib/integrations";
import { ROLE_LABEL, getStudentRecord, hasRole, requireViewer } from "@/lib/session";

export const metadata = { title: "My profile" };

export default async function Profile() {
  const v = await requireViewer();
  return (
    <>
      <PageHeader title="My profile" description={v.misId ? "To correct anything here, update your record in MIS." : undefined} />
      <div className="space-y-5">
        <Panel title="LMS account"><Details columns={3} items={[["Name", v.name], ["Institute email", v.email], ["Roles", v.roles.map((r) => ROLE_LABEL[r]).join(", ")]]} /></Panel>
        {hasRole(v, "STUDENT") && (
          <IntegratedPanel title="Student record" system="MIS" load={() => getStudentRecord(v.misId ?? "")}>
            {(s) => s ? <Details columns={3} items={[["Roll number", s.rollNo], ["Register number", s.registerNo], ["Programme", { BTECH: "BTech", MTECH: "MTech", PHD: "PhD" }[s.programme]], ["Department", s.departmentId], ["Semester", s.semester], ["Joined in", s.batch], ["CGPA", s.cgpa?.toFixed(2)], ["Date of birth", fmtDate(s.dateOfBirth)], ["Blood group", s.bloodGroup], ["Phone", s.phone], ["Hostel", s.hostel], ["Home", s.address], ["Guardian", s.guardian]]} /> : <EmptyState title="MIS has no record for you" body="Contact the academic office with your roll number." />}
          </IntegratedPanel>
        )}
        {(hasRole(v, "FACULTY") || hasRole(v, "HOD")) && v.misId && (
          <IntegratedPanel title="Faculty record" system="MIS" load={() => mis.getFaculty(v.misId!)}>
            {(f) => f ? <Details columns={3} items={[["Faculty id", f.id], ["Designation", f.designation], ["Department", f.departmentId], ["Cabin", f.cabin], ["Phone", f.phone], ["Office hours", f.officeHours], ["Specialisation", f.specialisation]]} /> : <EmptyState title="MIS has no record for you" />}
          </IntegratedPanel>
        )}
      </div>
    </>
  );
}
