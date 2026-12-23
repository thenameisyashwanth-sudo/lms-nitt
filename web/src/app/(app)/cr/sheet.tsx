"use client";
import { useState } from "react";
import { markFacultyAttendance } from "@/app/actions/cr";
import { StatusOf } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CR_STATUSES, type CrRecord, type CrStatus } from "@/lib/store/types";
import { cn } from "@/lib/utils";

interface Row { slot: number; offeringId: string; start: string; end: string; code: string; name: string; faculty: string; started: boolean; record: CrRecord | null }

function Item({ row, faculty }: { row: Row; faculty: string[] }) {
  const [editing, setEditing] = useState(!row.record);
  const [status, setStatus] = useState<CrStatus | null>(row.record?.status ?? null);
  const [substitute, setSubstitute] = useState(row.record?.substituteName ?? "");
  const [remark, setRemark] = useState(row.record?.remark ?? "");
  const [pending, run] = useAction();
  const id = `slot-${row.slot}`;
  return (
    <li className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
        <div><p className="text-muted-foreground tabular-nums">{row.start} to {row.end}</p><p className="text-base font-medium">{row.code} {row.name}</p><p className="text-muted-foreground">{row.faculty}</p></div>
        {!row.started ? <span className="text-muted-foreground">Starts at {row.start}</span> : !editing && row.record && <span className="flex items-center gap-3"><StatusOf value={row.record.status} /><Button size="sm" variant="outline" onClick={() => setEditing(true)}>Change</Button></span>}
      </div>
      {row.started && !editing && row.record && (row.record.substituteName || row.record.remark) && <p className="mt-2 text-sm text-muted-foreground">{[row.record.substituteName && `Taken by ${row.record.substituteName}`, row.record.remark].filter(Boolean).join(". ")}</p>}
      {row.started && editing && (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); if (status) run(() => markFacultyAttendance({ slot: row.slot, offeringId: row.offeringId, status, substituteName: substitute, remark }), (r) => r.ok && setEditing(false)); }}>
          <div role="radiogroup" aria-label={`Status of ${row.code} at ${row.start}`} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {CR_STATUSES.map((s) => <label key={s} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring", status === s ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-accent")}><input type="radio" name={id} value={s} checked={status === s} onChange={() => setStatus(s)} className="sr-only" />{s}</label>)}
          </div>
          {status && (
            <div className="flex flex-wrap items-end gap-3">
              {status === "Substitute" && <div className="min-w-56 flex-1 space-y-1.5"><Label htmlFor={`${id}-sub`}>Who took the class?</Label><Input id={`${id}-sub`} required list={`${id}-faculty`} value={substitute} onChange={(e) => setSubstitute(e.target.value)} /><datalist id={`${id}-faculty`}>{faculty.map((f) => <option key={f} value={f} />)}</datalist></div>}
              <div className="min-w-56 flex-1 space-y-1.5"><Label htmlFor={`${id}-remark`}>Remark (optional)</Label><Input id={`${id}-remark`} maxLength={300} value={remark} onChange={(e) => setRemark(e.target.value)} /></div>
              <Button disabled={pending}>{pending ? "Saving" : "Save"}</Button>
              {row.record && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          )}
        </form>
      )}
    </li>
  );
}
export const CrSheet = ({ rows, faculty }: { rows: Row[]; faculty: string[] }) => <ul className="divide-y">{rows.map((r) => <Item key={`${r.slot}-${r.record?.updatedAt}`} row={r} faculty={faculty} />)}</ul>;
