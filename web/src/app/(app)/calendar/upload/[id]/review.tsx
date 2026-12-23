"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { publishSheet, removeSheet, saveSheetDay } from "@/app/actions/calendar-sheets";
import { Confirm } from "@/components/lms/confirm";
import { fieldClass } from "@/components/lms/filters";
import { EmptyState, Figures, Panel, StatusOf } from "@/components/lms/page";
import { SemesterGrid } from "@/components/lms/semester-grid";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { checkDays, toEvents } from "@/lib/calendar-pdf";
import { fmtDate, fmtLongDate } from "@/lib/dates";
import { EVENT_TYPES, type CalendarDay, type CalendarSheet } from "@/lib/store/types";
import { cn } from "@/lib/utils";

const readable = (note: string) => note.replace(/\d{4}-\d{2}-\d{2}/g, (d) => fmtDate(d));

function DayForm({ sheetId, day, onClose }: { sheetId: string; day: CalendarDay; onClose: () => void }) {
  const [pending, run] = useAction();
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      run(() => saveSheetDay(sheetId, { date: day.date, workingDay: f.get("workingDay") ? Number(f.get("workingDay")) : null, title: String(f.get("title")), type: String(f.get("type")) as CalendarDay["type"] }), (r) => r.ok && onClose());
    }}>
      <div className="space-y-1.5"><Label htmlFor="workingDay">Working day number</Label><Input id="workingDay" name="workingDay" type="number" min={1} max={366} defaultValue={day.workingDay ?? ""} aria-describedby="wd-help" /><p id="wd-help" className="text-xs text-muted-foreground">Leave empty if classes do not run.</p></div>
      <div className="space-y-1.5"><Label htmlFor="title">What happens on this day (optional)</Label><Input id="title" name="title" maxLength={160} defaultValue={day.title} /></div>
      <div className="space-y-1.5"><Label htmlFor="type">Type</Label><select id="type" name="type" defaultValue={day.type ?? "Event"} className={cn(fieldClass, "w-full")}>{EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button disabled={pending}>Save day</Button></DialogFooter>
    </form>
  );
}

export function Review({ sheet }: { sheet: CalendarSheet }) {
  const router = useRouter();
  const [pending, run] = useAction();
  const [names, setNames] = useState({ programmes: sheet.programmes, session: sheet.session });
  const [day, setDay] = useState<CalendarDay | null>(null);
  const notes = checkDays(sheet.days);
  const events = toEvents(sheet.days, sheet.id);
  const count = (type: string) => events.filter((e) => e.type === type).length;
  const live = sheet.status === "Published";
  const publish = () => run(() => publishSheet(sheet.id, names), (r) => r.ok && !live && r.href && router.push(r.href));
  return (
    <div className="space-y-5">
      <Panel title={live ? "Published calendar" : "Publish"} action={<StatusOf value={sheet.status} />}>
        <div className="grid items-end gap-4 sm:grid-cols-[2fr_1fr] lg:grid-cols-[3fr_1fr_auto]">
          <div className="space-y-1.5"><Label htmlFor="programmes">For</Label><Input id="programmes" value={names.programmes} maxLength={160} placeholder="B.Tech. (I) and B.Arch. (I)" onChange={(e) => setNames({ ...names, programmes: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="session">Session</Label><Input id="session" value={names.session} maxLength={60} placeholder="July 2026" onChange={(e) => setNames({ ...names, session: e.target.value })} /></div>
          <div className="flex flex-wrap gap-2">
            {live ? <Button disabled={pending || (names.programmes === sheet.programmes && names.session === sheet.session)} onClick={publish}>Save names</Button>
              : <Confirm title="Publish this calendar?" body={<>Everyone can see it and download the PDF, and they are notified. An earlier calendar with the same programmes and session is replaced.{notes.length > 0 && <strong className="mt-2 block font-semibold">{notes.length} {notes.length === 1 ? "day still needs" : "days still need"} a look.</strong>}</>} action="Publish calendar" onConfirm={publish} trigger={<Button disabled={pending || !names.programmes.trim() || !names.session.trim()}>Publish calendar</Button>} />}
            <Confirm danger title="Remove this calendar?" body={live ? "It disappears for everyone, and so does its PDF. This cannot be undone." : "The draft and its PDF go away. This cannot be undone."} action="Remove calendar" onConfirm={() => run(() => removeSheet(sheet.id), (r) => r.ok && r.href && router.push(r.href))} trigger={<Button variant="outline" disabled={pending}>Remove</Button>} />
          </div>
        </div>
      </Panel>
      {sheet.days.length ? (
        <>
          <Figures items={[{ label: "Working days", value: sheet.days.filter((d) => d.workingDay !== null).length }, { label: "Holidays", value: count("Holiday") }, { label: "Assessments", value: count("Exam") }, { label: "Days to look at", value: notes.length, tone: notes.length ? "warning" : undefined }]} />
          {notes.length > 0 && <div role="status" className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning"><p className="font-semibold">Check these days against the PDF</p><ul className="mt-1 list-disc pl-5">{notes.slice(0, 8).map((n) => <li key={n}>{readable(n)}</li>)}</ul>{notes.length > 8 && <p className="mt-1">And {notes.length - 8} more.</p>}</div>}
          <Panel flush className="overflow-hidden"><SemesterGrid days={sheet.days} onPick={setDay} flagged={new Set(notes.flatMap((n) => n.match(/^\d{4}-\d{2}-\d{2}/) ?? []))} /></Panel>
        </>
      ) : <Panel><EmptyState title="The days could not be read from this PDF" body="It may be a scan or use another layout. You can still publish it: people can open and download the PDF, without working days on screen." /></Panel>}
      <Dialog open={!!day} onOpenChange={(o) => !o && setDay(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{day && fmtLongDate(day.date)}</DialogTitle><DialogDescription>{live ? "This calendar is live. Your change shows at once." : "Only you see this until you publish."}</DialogDescription></DialogHeader>
          {day && <DayForm sheetId={sheet.id} day={day} onClose={() => setDay(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
