"use client";
import { FileDown, Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { setDraftStatus } from "@/app/actions/attendance";
import { EmptyState, Panel } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import type { AttendanceDraft } from "@/lib/store/types";

export function PendingList({ pending, entered }: { pending: AttendanceDraft[]; entered: AttendanceDraft[] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, run] = useAction();
  const selected = chosen.filter((id) => pending.some((d) => d.id === id));
  const mark = (ids: string[], on: boolean) => run(() => setDraftStatus(ids, on), (r) => r.ok && setChosen([]));
  return (
    <div className="space-y-5">
      <Panel title={`Waiting (${pending.length})`} flush action={pending.length > 0 && <Button size="sm" disabled={!selected.length || busy} onClick={() => mark(selected, true)}>{selected.length ? `Mark ${selected.length} as entered` : "Mark as entered"}</Button>}>
        {pending.length ? (
          <>
            <label className="flex min-h-11 items-center gap-3 border-b bg-muted px-4 text-sm font-medium sm:px-5"><Checkbox checked={selected.length === pending.length ? true : selected.length ? "indeterminate" : false} onCheckedChange={(c) => setChosen(c === true ? pending.map((d) => d.id) : [])} /> Select all</label>
            <ul className="divide-y">
              {pending.map((d) => (
                <li key={d.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-5">
                  <Checkbox className="mt-1" aria-label={`Select ${d.courseCode}, ${fmtDate(d.date)}, ${d.startTime}`} checked={selected.includes(d.id)} onCheckedChange={(c) => setChosen(c ? [...selected, d.id] : selected.filter((x) => x !== d.id))} />
                  <span className="min-w-52 flex-1"><Link href={`/attendance-assistant/${d.id}`} className="font-medium hover:underline">{d.courseCode} {d.courseName}</Link><span className="block text-muted-foreground tabular-nums">{fmtDate(d.date)}, {d.startTime} to {d.endTime}. {d.classLabel}</span><span className="mt-0.5 block tabular-nums"><span className="font-medium">{d.absentees.length} absent of {d.total}</span>{d.absentees.length > 0 && <>: {d.absentees.map((r) => r.slice(-3)).join(", ")}</>}</span></span>
                  <span className="flex flex-wrap gap-1.5">
                    <Button asChild size="sm" variant="ghost"><a href={`/api/export/attendance-draft?id=${encodeURIComponent(d.id)}&format=csv`} download><FileDown /> CSV</a></Button>
                    <Button asChild size="sm" variant="ghost"><a href={`/api/export/attendance-draft?id=${encodeURIComponent(d.id)}&format=pdf&view=1`} target="_blank" rel="noreferrer"><Printer /> Print</a></Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => mark([d.id], true)}>Entered in MIS</Button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : <EmptyState title="Nothing is waiting" body="Attendance you save in class appears here until you enter it in MIS." action={{ label: "Take attendance", href: "/attendance-assistant" }} />}
      </Panel>
      {entered.length > 0 && (
        <Panel title="Entered in MIS" flush>
          <ul className="divide-y">{entered.map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm sm:px-5"><span><span className="font-medium">{d.courseCode}</span> <span className="text-muted-foreground tabular-nums">{fmtDate(d.date)}, {d.startTime}. {d.absentees.length} absent. {d.enteredAt && `Marked ${fmtDateTime(d.enteredAt)}`}</span></span><Button size="sm" variant="ghost" disabled={busy} onClick={() => mark([d.id], false)}>Move back to pending</Button></li>)}</ul>
        </Panel>
      )}
    </div>
  );
}
