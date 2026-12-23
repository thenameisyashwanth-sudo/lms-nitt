import { forbidden } from "next/navigation";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, PageHeader, Panel, Status } from "@/components/lms/page";
import { MisPortal } from "@/components/lms/mis-portal";
import { fmtDate } from "@/lib/dates";
import { mis } from "@/lib/integrations";
import { requireAccess } from "@/lib/session";

export const metadata = { title: "Assessments and marks" };

export default async function Marks({ searchParams }: PageProps<"/marks">) {
  const v = await requireAccess("marks");
  if (v.programme === "PHD") forbidden();
  const asked = (await searchParams).semester;
  const loaded = await attempt(() => mis.getMarks(v.misId ?? ""));
  if (loaded.error) return <><PageHeader title="Assessments and marks" source="MIS" /><Panel><MisPortal what="Your marks are" /></Panel></>;
  const semesters = [...new Map(loaded.data.map((m) => [m.semesterId, m.semesterLabel]))];
  const list = loaded.data.filter((m) => (typeof asked === "string" && asked ? m.semesterId === asked : m.current));
  return (
    <>
      <PageHeader title="Assessments and marks" source="MIS" description="If a mark looks wrong, speak to the course faculty. They correct it in MIS." />
      <Filters className="mb-5" fields={[{ name: "semester", label: "Semester", type: "select", allLabel: "This semester", options: semesters.slice(1).map(([value, label]) => ({ value, label })) }]} />
      {list.length ? (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          {list.map((m) => {
            const done = m.components.filter((c) => c.scored !== null);
            return (
              <Panel key={m.offeringId} title={`${m.code} ${m.name}`} flush action={m.grade ? <Status tone="info">Grade {m.grade}</Status> : <span className="text-sm tabular-nums">{done.length ? <><strong className="font-semibold">{done.reduce((t, c) => t + c.scored!, 0)}</strong> of {done.reduce((t, c) => t + c.max, 0)} so far</> : "No marks yet"}</span>}>
                <table className="w-full text-sm">
                  <caption className="sr-only">Marks for {m.code}</caption>
                  <thead className="text-left text-muted-foreground"><tr><th scope="col" className="px-4 py-2 font-medium sm:px-5">Assessment</th><th scope="col" className="px-2 py-2 font-medium max-sm:hidden">Date</th><th scope="col" className="px-4 py-2 text-right font-medium sm:px-5">Marks</th></tr></thead>
                  <tbody>{m.components.map((c) => <tr key={c.name} className="border-t"><th scope="row" className="px-4 py-2.5 text-left font-normal sm:px-5">{c.name}<span className="block text-xs text-muted-foreground sm:hidden">{fmtDate(c.date)}</span></th><td className="px-2 py-2.5 text-muted-foreground max-sm:hidden">{fmtDate(c.date)}</td><td className="px-4 py-2.5 text-right sm:px-5">{c.scored === null ? <span className="text-muted-foreground">Out of {c.max}, not marked yet</span> : <><strong className="font-semibold">{c.scored}</strong> / {c.max}</>}</td></tr>)}</tbody>
                </table>
              </Panel>
            );
          })}
        </div>
      ) : <Panel><EmptyState title="No assessments yet" body="They appear here when MIS lists them." /></Panel>}
    </>
  );
}
