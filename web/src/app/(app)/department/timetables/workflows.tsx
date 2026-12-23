"use client";
import { useState } from "react";
import { actOnTimetable } from "@/app/actions/department";
import { Confirm } from "@/components/lms/confirm";
import { Panel, StatusOf, TextLink } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { TimetableWorkflow } from "@/lib/integrations/timetable/types";

export function WorkflowList({ items, opened }: { items: TimetableWorkflow[]; /** The class someone came here for */ opened?: string }) {
  const [pending, run] = useAction();
  const [asking, setAsking] = useState<TimetableWorkflow | null>(null);
  const [note, setNote] = useState("");
  return (
    <Panel title="Class timetables" flush>
      <ul className="divide-y">
        {items.map((w) => (
          <li key={w.classId} id={w.classId} className={cn("scroll-mt-24 px-4 py-3.5 text-sm sm:px-5", w.classId === opened && "bg-brass-soft/60 ring-2 ring-brass-line ring-inset")}>
            <div className="flex flex-wrap items-start justify-between gap-2"><span><span className="font-medium">{w.classLabel}</span><span className="block text-muted-foreground">Revision {w.revision}, updated {fmtDate(w.updatedOn)}</span>{w.note && <span className="mt-1 block">You asked: {w.note}</span>}</span><StatusOf value={w.status} /></div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {(w.status === "Awaiting approval" || w.status === "Changes requested") && <Button size="sm" disabled={pending} onClick={() => run(() => actOnTimetable({ classId: w.classId, action: "approve" }))}>Approve</Button>}
              {w.status === "Approved" && <Confirm title="Publish this timetable?" body={`${w.classLabel}. Students and faculty see it at once and are notified.`} action="Publish timetable" onConfirm={() => run(() => actOnTimetable({ classId: w.classId, action: "publish" }))} trigger={<Button size="sm" disabled={pending}>Publish</Button>} />}
              {(w.status === "Awaiting approval" || w.status === "Approved") && <Button size="sm" variant="outline" disabled={pending} onClick={() => { setNote(""); setAsking(w); }}>Request changes</Button>}
              <TextLink href={`/timetable?scope=class&id=${w.classId}`}>View timetable</TextLink>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={!!asking} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Request changes</DialogTitle><DialogDescription>{asking?.classLabel}. The Timetable team gets your note.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (asking) run(() => actOnTimetable({ classId: asking.classId, action: "request-changes", note }), (r) => r.ok && setAsking(null)); }}>
            <div className="space-y-1.5"><Label htmlFor="note">What should change?</Label><Textarea id="note" required maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setAsking(null)}>Cancel</Button><Button disabled={pending}>Send request</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
