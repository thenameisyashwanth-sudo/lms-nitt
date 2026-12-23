import { ChangeClass } from "./change-dialog";
import { Decide, TakeBack } from "./decide";
import { Filters } from "@/components/lms/filters";
import { attempt } from "@/components/lms/integrated";
import { EmptyState, ErrorState, PageHeader, Panel, Status, StatusOf } from "@/components/lms/page";
import { classKey, classOf, describeChange, weekOf } from "@/lib/class-changes";
import { today } from "@/lib/clock";
import { fmtDate, fmtLongDate, isIsoDate } from "@/lib/dates";
import { campus } from "@/lib/integrations";
import { changeableClasses, lockedReason, problemWith } from "@/lib/services/class-changes";
import { hasRole, requireAccess } from "@/lib/session";
import { store, type ClassChange } from "@/lib/store";

export const metadata = { title: "Class changes" };
const ROW = "flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5 px-4 py-3.5 text-sm sm:px-5";

/** What changes, for which class, and why. */
function Change({ c, children }: { c: ClassChange; children?: React.ReactNode }) {
  return (
    <span className="min-w-0 flex-1 basis-72">
      <span className="block font-medium">{classOf(c)}</span>
      <span className="block">{describeChange(c)}</span>
      <span className="block text-muted-foreground">{c.classLabel}. {c.reason}.</span>
      {children}
    </span>
  );
}

export default async function ClassChanges({ searchParams }: PageProps<"/class-changes">) {
  const v = await requireAccess("classChanges", "write");
  const q = await searchParams;
  const head = hasRole(v, "HOD"), now = today();
  const date = isIsoDate(q.date) && q.date >= now ? q.date : now;
  const only = typeof q.class === "string" ? q.class : "";
  const all = await store.classChange.find(head ? { departmentId: v.departmentId ?? "none" } : { facultyId: v.misId ?? "none" }, { orderBy: "date", desc: true, limit: 200 });
  const waiting = all.filter((c) => c.status === "Requested").reverse();
  const settled = all.filter((c) => c.status !== "Requested").slice(0, 30);
  const loaded = await attempt(async () => ({
    classes: head ? await campus.listClasses(v.departmentId ?? "none") : [], sessions: await changeableClasses(v, date),
    problems: head ? new Map(await Promise.all(waiting.map(async (c) => [c.id, await problemWith(v, c)] as const))) : new Map<string, string | null>(),
  }));
  const header = <PageHeader title="Class changes" source="Timetable" description={head ? "Change one class on one date. The weekly timetable stays the same, and the class is told at once." : "Ask your HOD to cancel, move or hand over one of your classes. The weekly timetable stays the same."} />;
  if (loaded.error) return <>{header}<Panel><ErrorState system={loaded.error.system} /></Panel></>;
  const { classes, problems } = loaded.data;
  const sessions = loaded.data.sessions.filter((s) => !only || s.classId === only);
  const asked = new Set(waiting.map((c) => c.activeKey));
  return (
    <>
      {header}
      <div className="space-y-5">
        {(head || waiting.length > 0) && (
          <Panel title={head ? "Waiting for your decision" : "Waiting for your HOD"} flush>
            {waiting.length ? (
              <ul className="divide-y">{waiting.map((c) => {
                const problem = problems.get(c.id) ?? null;
                return (
                  <li key={c.id} className={ROW}>
                    <Change c={c}><span className="block text-muted-foreground">Asked by {c.requestedByName}, {fmtDate(c.createdAt)}</span>{problem && <span className="mt-1.5 block font-medium text-warning">Not possible any more. {problem}.</span>}</Change>
                    {head ? <Decide id={c.id} title={classOf(c)} summary={describeChange(c)} possible={!problem} /> : <TakeBack id={c.id} title={classOf(c)} />}
                  </li>
                );
              })}</ul>
            ) : <EmptyState title="Nothing is waiting" body="Requests from your faculty appear here." />}
          </Panel>
        )}
        <div>
          <Filters className="mb-4" fields={[{ name: "date", label: "Day", type: "date", fallback: now }, ...(head ? [{ name: "class", label: "Class", type: "select" as const, options: classes.map((c) => ({ value: c.id, label: c.label })) }] : [])]} />
          <Panel title={`${head ? "Classes" : "Your classes"} on ${fmtLongDate(date)}`} flush>
            {sessions.length ? (
              <ul className="divide-y">{sessions.map((s) => {
                const key = classKey(s), locked = lockedReason(s) ?? (asked.has(key) ? "Request sent" : null);
                return (
                  <li key={key} className={`${ROW} items-center`}>
                    <span className="flex min-w-0 flex-1 basis-60 gap-4"><span className="w-11 shrink-0 font-semibold tabular-nums">{s.start}</span><span className="min-w-0"><span className="block font-medium">{s.code} {s.name}</span><span className="block text-muted-foreground">{[s.classLabel, head && s.facultyName, s.room].filter(Boolean).join(", ")}</span>{s.change && <span className="mt-1 block"><Status tone="brass">{s.change.note}</Status></span>}</span></span>
                    {locked ? <span className="text-muted-foreground">{locked}</span> : <ChangeClass direct={head} week={weekOf(s.date)} today={now} session={{ key, date: s.date, start: s.start, code: s.code, name: s.name, classLabel: s.classLabel, facultyName: s.facultyName, room: s.room }} department={v.departmentId ?? ""} />}
                  </li>
                );
              })}</ul>
            ) : <EmptyState title="No classes on this day" body="Choose another day above." />}
          </Panel>
        </div>
        <Panel title="Earlier decisions" flush>
          {settled.length ? (
            <ul className="divide-y">{settled.map((c) => (
              <li key={c.id} className={ROW}>
                <Change c={c}>{c.decidedByName && <span className="block text-muted-foreground">{c.status} by {c.decidedByName}, {fmtDate(c.decidedAt ?? c.createdAt)}{c.note && `. ${c.note}`}</span>}</Change>
                <span className="flex items-center gap-2"><StatusOf value={c.status} />{head && c.status === "Approved" && c.date >= now && <TakeBack id={c.id} title={classOf(c)} undo />}</span>
              </li>
            ))}</ul>
          ) : <EmptyState title="No changes yet" />}
        </Panel>
      </div>
    </>
  );
}
