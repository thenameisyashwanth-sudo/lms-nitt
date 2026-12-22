"use client";
import { useMemo, useState } from "react";
import { allotGuide } from "@/app/actions/department";
import { DataTable } from "@/components/lms/data-table";
import { fieldClass } from "@/components/lms/filters";
import { EmptyState, Panel, Status } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { Allotment } from "@/lib/integrations/campus/types";
import { cn } from "@/lib/utils";

interface Guide { id: string; name: string; departmentId: string; specialisation: string; load: number }
const LABEL = { BTECH: "BTech", MTECH: "MTech", PHD: "PhD" };
const COLUMNS = [{ key: "name", header: "Student" }, { key: "programme", header: "Programme", wide: true }, { key: "project", header: "Project", wide: true }, { key: "guide", header: "Guide" }, { key: "action", header: "", sortable: false }];

export function AllotmentTable({ rows, faculty }: { rows: Allotment[]; faculty: Guide[] }) {
  const [open, setOpen] = useState<Allotment | null>(null);
  const [guide, setGuide] = useState("");
  const [pending, run] = useAction();
  const data = useMemo(() => rows.map((a) => ({
    id: a.rollNo, values: { name: `${a.studentName} ${a.rollNo}`, guide: a.guideName ?? "" },
    cells: { name: <><span className="font-medium">{a.studentName}</span><span className="block text-xs text-muted-foreground tabular-nums">{a.rollNo}, {a.departmentId}</span></>, programme: LABEL[a.programme], project: a.projectTitle, guide: a.guideName ?? <Status tone="warning">Waiting</Status>, action: <Button size="sm" variant="outline" aria-label={`${a.guideId ? "Change" : "Allot"} guide for ${a.studentName}`} onClick={() => { setGuide(a.guideId ?? ""); setOpen(a); }}>{a.guideId ? "Change" : "Allot"}</Button> },
  })), [rows]);
  return (
    <Panel flush>
      <DataTable caption="Guide allotment" search="Search students or guides" columns={COLUMNS} rows={data} empty={<EmptyState title="No students match" body="Clear the filters to see everyone." />} />
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{open?.guideId ? "Change guide" : "Allot a guide"}</DialogTitle><DialogDescription>{open?.studentName}, {open?.rollNo}. Both people are notified.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (open) run(() => allotGuide({ rollNo: open.rollNo, guideId: guide }), (r) => r.ok && setOpen(null)); }}>
            <div className="space-y-1.5"><Label htmlFor="guide">Guide</Label><select id="guide" required value={guide} onChange={(e) => setGuide(e.target.value)} className={cn(fieldClass, "w-full")}><option value="" disabled>Choose a guide</option>{faculty.filter((f) => f.departmentId === open?.departmentId).map((f) => <option key={f.id} value={f.id}>{f.name}, {f.specialisation}, {f.load} {f.load === 1 ? "student" : "students"}</option>)}</select></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(null)}>Cancel</Button><Button disabled={pending || !guide || guide === open?.guideId}>{open?.guideId ? "Change guide" : "Allot guide"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
