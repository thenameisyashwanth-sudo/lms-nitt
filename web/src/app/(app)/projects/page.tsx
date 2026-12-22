import { forbidden } from "next/navigation";
import { IntegratedPanel, attempt } from "@/components/lms/integrated";
import { Details, EmptyState, PageHeader, Panel, Status, StatusOf } from "@/components/lms/page";
import { MisPortal } from "@/components/lms/mis-portal";
import { fmtDate } from "@/lib/dates";
import { campus, mis } from "@/lib/integrations";
import type { Project } from "@/lib/integrations/mis/types";
import { getStudentRecord, hasRole, requireAccess } from "@/lib/session";

export const metadata = { title: "Projects" };

function Reviews({ p }: { p: Project }) {
  return (
    <Panel title="Reviews" source="MIS" flush>
      <ol className="divide-y">
        {p.reviews.map((r) => (
          <li key={r.name} className="grid gap-x-6 gap-y-1 px-4 py-3.5 text-sm sm:px-5 md:grid-cols-[12rem_1fr_7rem]">
            <span><span className="font-medium">{r.name}</span><span className="block text-muted-foreground">{fmtDate(r.date)}</span></span>
            <span>{r.remarks ?? <span className="text-muted-foreground">Remarks appear after the review.</span>}<span className="block text-xs text-muted-foreground">Panel: {r.panel.join(", ")}</span></span>
            <span className="tabular-nums md:text-right">{r.marks === null ? <Status>Upcoming</Status> : <><strong className="font-semibold">{r.marks}</strong> / {r.max}</>}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
function Submissions({ p }: { p: Project }) {
  return <Panel title="Submissions" source="MIS" flush><ul className="divide-y">{p.submissions.map((s) => <li key={s.name} className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5"><span><span className="font-medium">{s.name}</span><span className="block text-muted-foreground">{s.submittedOn ? `Submitted ${fmtDate(s.submittedOn)}` : `Due ${fmtDate(s.dueDate)}`}</span></span><StatusOf value={s.status} /></li>)}</ul></Panel>;
}

// TODO(confirm): every MTech item below (phases, viva, publications, assistantship) with the academic office.
function MtechExtras({ p }: { p: Project }) {
  return (
    <>
      <Panel title="Phases" source="MIS" flush><ol className="divide-y">{p.phases.map((f) => <li key={f.name} className="flex items-start justify-between gap-3 px-4 py-3 text-sm sm:px-5"><span><span className="font-medium">{f.name}</span> <span className="text-muted-foreground">Semester {f.semester}</span><span className="block text-muted-foreground">{f.title}</span></span><StatusOf value={f.status} /></li>)}</ol></Panel>
      <Panel title="Viva voce" source="MIS">{p.viva?.date ? <Details items={[["Date", fmtDate(p.viva.date)], ["Examiners", p.viva.examiners.join(", ")], ["Result", p.viva.result ?? "Awaited"]]} /> : <EmptyState title="Viva is not scheduled yet" body="The date and examiners appear here after you submit the final thesis." />}</Panel>
      <Panel title="Publications and internships" source="MIS"><ul className="space-y-3 text-sm">{p.publications.map((x) => <li key={x.title}><span className="font-medium">{x.title}</span><span className="block text-muted-foreground">{x.venue}. {x.status}.</span></li>)}{p.internships.map((x) => <li key={x.organisation}><span className="font-medium">{x.role}, {x.organisation}</span><span className="block text-muted-foreground">{x.period}</span></li>)}{!p.publications.length && !p.internships.length && <li className="text-muted-foreground">Nothing recorded yet.</li>}</ul></Panel>
      <Panel title="Teaching assistantship" source="MIS">{p.assistantship ? <Details items={[["Duty", p.assistantship.duty], ["Supervisor", p.assistantship.supervisor], ["Hours each week", p.assistantship.hoursPerWeek], ["Hours this month", p.assistantship.hoursThisMonth]]} /> : <EmptyState title="No assistantship" body="This applies to stipend holders." />}</Panel>
    </>
  );
}

export default async function Projects() {
  const v = await requireAccess("guideAllotment");
  if (!hasRole(v, "STUDENT") || v.programme === "PHD") forbidden();
  const loaded = await attempt(async () => ({ p: await mis.getProject(v.misId ?? ""), record: await getStudentRecord(v.misId ?? "") }));
  if (loaded.error) {
    return (
      <>
        <PageHeader title="Projects" />
        <div className="space-y-5">
          <IntegratedPanel title="Your guide" system="Common database" load={async () => { const s = await getStudentRecord(v.misId ?? ""); return s && (await campus.listAllotments({ departmentId: s.departmentId, programme: s.programme })).find((a) => a.rollNo === s.rollNo); }}>
            {(a) => a ? <Details columns={3} items={[["Project", a.projectTitle ?? "Title not set yet"], ["Guide", a.guideName ?? "Not allotted yet"], ["Allotted on", a.updatedOn ? fmtDate(a.updatedOn) : null]]} /> : <EmptyState title="No project yet" body="Your guide appears here when your project phase starts." />}
          </IntegratedPanel>
          <Panel title="Reviews and submissions"><MisPortal what="Review marks and submissions are" /></Panel>
        </div>
      </>
    );
  }
  const { p, record } = loaded.data;
  if (!p) return <><PageHeader title="Projects" /><Panel source="MIS"><EmptyState title="No project assigned yet" body={record?.programme === "MTECH" ? "MTech projects start in semester 3, after a guide is allotted." : "Projects start in the pre-final or final year. Your title, guide and review dates appear here."} /></Panel></>;
  const mtech = p.kind === "MTech project";
  return (
    <>
      <PageHeader title={p.title} description={p.kind} source="MIS" />
      <div className="space-y-5">
        <Panel title="Overview" action={<StatusOf value={p.status} />}>
          <p className="mb-5 max-w-prose text-sm">{p.abstract}</p>
          <Details columns={3} items={[["Guide", p.guide], ["Guide email", p.guideEmail], ["Allotment", <StatusOf key="s" value={p.allotmentStatus} />], ...(mtech ? [["Co-guide", p.coGuide ?? "None"] as [string, string]] : []), ...(p.team.length > 1 ? [["Team", <ul key="t">{p.team.map((t) => <li key={t.rollNo}>{t.name} <span className="font-normal text-muted-foreground">{t.rollNo}</span></li>)}</ul>] as [string, React.ReactNode]] : [])]} />
        </Panel>
        <Reviews p={p} />
        <div className="gap-5 space-y-5 *:break-inside-avoid lg:columns-2"><Submissions p={p} />{mtech && <MtechExtras p={p} />}</div>
      </div>
    </>
  );
}
