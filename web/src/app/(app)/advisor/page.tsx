import { forbidden } from "next/navigation";
import { IntegratedPanel } from "@/components/lms/integrated";
import { Details, EmptyState, PageHeader } from "@/components/lms/page";
import { PersonPhoto } from "@/components/lms/person-photo";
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
          {(f) => f ? <div className="flex flex-col gap-6 sm:flex-row sm:gap-8"><PersonPhoto name={f.name} url={null} className="size-24 text-3xl" /><div className="min-w-0 flex-1"><p className="font-display text-2xl leading-tight font-semibold">{f.name}</p><p className="mt-1 mb-5 text-muted-foreground">{f.designation}, {f.departmentId}</p><Details items={[["Email", <a key="e" href={`mailto:${f.email}`} className="text-primary underline underline-offset-4">{f.email}</a>], ["Cabin", f.cabin], ["Office hours", f.officeHours], ["Phone", f.phone]]} /></div></div> : <EmptyState title="No advisor assigned yet" body="Ask your department office." />}
        </IntegratedPanel>
      )}
    </>
  );
}
