"use client";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { previewReschedule, rescheduleDay } from "@/app/actions/department";
import { Confirm } from "@/components/lms/confirm";
import { Panel } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtLongDate } from "@/lib/dates";
import type { ClassSession } from "@/lib/integrations/timetable/types";

type Preview = { source: string; sessions: ClassSession[]; people: number };

export function RescheduleForm({ today }: { today: string }) {
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [pending, run] = useAction();
  // A preview only counts for the date it was made for.
  const shown = preview?.source === source ? preview : null;

  async function load() {
    setLoading(true); setError("");
    try {
      const r = await previewReschedule(source);
      if (r.ok) setPreview({ source, sessions: r.sessions, people: r.people }); else setError(r.error);
    } catch { setError("The preview did not load. Check your connection and try again."); }
    setLoading(false);
  }
  const ready = !!shown?.sessions.length && !!target && reason.trim().length >= 3;
  const byClass = shown ? [...Map.groupBy(shown.sessions, (s) => s.classLabel)] : [];
  return (
    <Panel title="Choose the dates">
      <form className="grid items-end gap-4 md:grid-cols-[1fr_auto_1fr_2fr_auto]" onSubmit={(e) => { e.preventDefault(); void load(); }}>
        <div className="space-y-1.5"><Label htmlFor="source">Move classes of</Label><Input id="source" type="date" required value={source} onChange={(e) => setSource(e.target.value)} /></div>
        <ArrowRight aria-hidden className="mb-2.5 size-4 text-muted-foreground max-md:hidden" />
        <div className="space-y-1.5"><Label htmlFor="target">To</Label><Input id="target" type="date" required min={today} value={target} onChange={(e) => setTarget(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="reason">Reason</Label><Input id="reason" required minLength={3} maxLength={200} placeholder="Sudden holiday" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <Button variant="outline" disabled={loading}>{loading ? "Loading" : "Preview classes"}</Button>
      </form>
      <div aria-live="polite">
        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
        {shown && !shown.sessions.length && <p className="mt-4 text-sm text-muted-foreground">There is no timetable for {fmtLongDate(shown.source)}. Choose a weekday in the semester.</p>}
        {!!shown?.sessions.length && (
          <div className="mt-6 border-t pt-5">
            <p className="font-medium">{shown.sessions.length} classes move{target && <> from {fmtLongDate(shown.source)} to {fmtLongDate(target)}</>}. {shown.people} students and faculty will be notified.</p>
            <ul className="mt-3 divide-y text-sm">{byClass.map(([label, list]) => <li key={label} className="grid gap-x-6 gap-y-1 py-2.5 md:grid-cols-[18rem_1fr]"><span className="font-medium">{label}</span><span className="text-muted-foreground tabular-nums">{list.map((s) => `${s.start} ${s.code}`).join(", ")}</span></li>)}</ul>
            <Confirm title="Move these classes?" body={<>All {shown.sessions.length} classes of {fmtLongDate(shown.source)} run on {target && fmtLongDate(target)}, at the same times. {shown.people} people are notified now.</>} action="Move classes" onConfirm={() => run(() => rescheduleDay({ sourceDate: source, targetDate: target, reason }), (r) => { if (r.ok) { setSource(""); setTarget(""); setReason(""); setPreview(null); } else setError(r.error); })} trigger={<Button className="mt-4" disabled={!ready || pending}>{pending ? "Moving" : "Move classes"}</Button>} />
          </div>
        )}
      </div>
    </Panel>
  );
}
