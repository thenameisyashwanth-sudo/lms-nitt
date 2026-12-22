import { forbidden } from "next/navigation";
import { IntegratedPanel } from "@/components/lms/integrated";
import { Details, EmptyState, PageHeader } from "@/components/lms/page";
import { campus } from "@/lib/integrations";
import { getStudentRecord, hasRole, requireViewer } from "@/lib/session";

export const metadata = { title: "Advisor" };

export default async function Advisor() {
  const v = await requireViewer();
  if (!hasRole(v, "STUDENT")) forbidden();
  const roll = v.misId ?? "";
  const isPhd = v.programme === "PHD";
  return (
    <>
      <PageHeader title={isPhd ? "Guide and committee" : "Faculty advisor"} description={isPhd ? undefined : "Your first contact for attendance, courses and anything that worries you."} />
      {isPhd ? (
        <IntegratedPanel title="Doctoral committee" system="Common database" load={() => campus.getDoctoralCommittee(roll)}>
          {(c) => c ? <Details columns={3} items={[["Guide", c.guide], ["Co-guide", c.coGuide ?? "None"], ...c.committee.map((m): [string, string] => [m.role, `${m.name}, ${m.department}`])]} /> : <EmptyState title="No committee yet" />}
        </IntegratedPanel>
      ) : (
        <IntegratedPanel title="Contact" system="Common database" load={async () => { const s = await getStudentRecord(roll); return s?.advisorId ? campus.getFaculty(s.advisorId) : null; }}>
          {(f) => f ? <Details columns={3} items={[["Name", f.name], ["Designation", f.designation], ["Department", f.departmentId], ["Email", <a key="e" href={`mailto:${f.email}`} className="text-primary underline underline-offset-4">{f.email}</a>], ["Cabin", f.cabin], ["Office hours", f.officeHours], ["Phone", f.phone]]} /> : <EmptyState title="No advisor assigned yet" body="Ask your department office." />}
        </IntegratedPanel>
      )}
    </>
  );
}
