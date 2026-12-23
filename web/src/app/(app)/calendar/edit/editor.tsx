"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { deleteEvent, publishCalendar, restoreVersion, saveEvent } from "@/app/actions/calendar";
import { Confirm } from "@/components/lms/confirm";
import { fieldClass } from "@/components/lms/filters";
import { EmptyState, Panel, Status, StatusOf } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fmtDateTime, fmtRange } from "@/lib/dates";
import { EVENT_TYPES, type CalendarEvent, type CalendarVersion } from "@/lib/store/types";
import { cn } from "@/lib/utils";

const schema = z.object({ title: z.string().trim().min(3, "Give the event a title of at least 3 letters").max(120), type: z.enum(EVENT_TYPES), startDate: z.string().min(1, "Choose a start date"), endDate: z.string().min(1, "Choose an end date"), description: z.string().max(500) }).refine((e) => e.endDate >= e.startDate, { message: "The end date is before the start date", path: ["endDate"] });
type Values = z.infer<typeof schema>;
const BLANK: Values = { title: "", type: "Event", startDate: "", endDate: "", description: "" };

function EventForm({ event, onClose }: { event: CalendarEvent | null; onClose: () => void }) {
  const [pending, run] = useAction();
  const { register, handleSubmit, setValue, getValues, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: event ?? BLANK });
  const error = (k: keyof Values) => errors[k] && <p id={`${k}-error`} role="alert" className="text-sm text-destructive">{errors[k]?.message}</p>;
  const aria = (k: keyof Values) => ({ id: k, "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });
  return (
    <form className="space-y-4" onSubmit={handleSubmit((data) => run(() => saveEvent({ ...data, id: event?.id }), (r) => r.ok && onClose()))}>
      <div className="space-y-1.5"><Label htmlFor="title">Title</Label><Input {...aria("title")} {...register("title")} />{error("title")}</div>
      <div className="space-y-1.5"><Label htmlFor="type">Type</Label><select {...aria("type")} {...register("type")} className={cn(fieldClass, "w-full")}>{EVENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="startDate">Starts</Label><Input type="date" {...aria("startDate")} {...register("startDate", { onChange: (e) => { if (!getValues("endDate") || getValues("endDate") < e.target.value) setValue("endDate", e.target.value); } })} />{error("startDate")}</div>
        <div className="space-y-1.5"><Label htmlFor="endDate">Ends</Label><Input type="date" {...aria("endDate")} {...register("endDate")} />{error("endDate")}</div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="description">Details (optional)</Label><Textarea rows={3} {...aria("description")} {...register("description")} /></div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button disabled={pending}>{event ? "Save to draft" : "Add to draft"}</Button></DialogFooter>
    </form>
  );
}

export function CalendarEditor({ events, state, removed, versions }: { events: CalendarEvent[]; state: Record<string, string>; removed: string[]; versions: (Omit<CalendarVersion, "snapshot"> & { count: number })[] }) {
  const [editing, setEditing] = useState<CalendarEvent | "new" | null>(null);
  const [note, setNote] = useState("");
  const [pending, run] = useAction();
  const changes = Object.keys(state).length + removed.length;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
      <Panel title="Draft calendar" flush action={<Button size="sm" onClick={() => setEditing("new")}><Plus /> Add event</Button>}>
        {events.length ? (
          <ul className="divide-y">
            {events.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                <span className="min-w-0 flex-1"><span className="font-medium">{e.title}</span> {state[e.id] && <Status tone="brass">{state[e.id]}</Status>}<span className="block text-muted-foreground tabular-nums">{fmtRange(e.startDate, e.endDate)}</span></span>
                <span className="max-sm:hidden"><StatusOf value={e.type} /></span>
                <Button variant="ghost" size="icon" aria-label={`Edit ${e.title}`} onClick={() => setEditing(e)}><Pencil /></Button>
                <Confirm danger title={`Remove “${e.title}”?`} body="It leaves the draft now, and the live calendar when you next publish." action="Remove event" onConfirm={() => run(() => deleteEvent(e.id))} trigger={<Button variant="ghost" size="icon" aria-label={`Remove ${e.title}`} disabled={pending}><Trash2 /></Button>} />
              </li>
            ))}
          </ul>
        ) : <EmptyState title="The draft is empty" body="Add the first event, or load an earlier version." />}
      </Panel>
      <div className="space-y-5 max-lg:order-first">
        <Panel title="Publish">
          <p className="text-sm" aria-live="polite">{changes ? `${changes} unpublished ${changes === 1 ? "change" : "changes"}.` : "The live calendar matches this draft."}</p>
          {removed.length > 0 && <p className="mt-2 text-sm text-muted-foreground">To be removed: {removed.join(", ")}</p>}
          <div className="mt-4 space-y-1.5"><Label htmlFor="note">What changed? (optional)</Label><Input id="note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} disabled={!changes} /></div>
          <Confirm title="Publish the calendar?" body={`${changes} ${changes === 1 ? "change goes" : "changes go"} live for every student and staff member, and they are notified.`} action="Publish calendar" onConfirm={() => run(() => publishCalendar(note), (r) => r.ok && setNote(""))} trigger={<Button className="mt-4 w-full" disabled={!changes || pending}>Publish calendar</Button>} />
        </Panel>
        <Panel title="Version history" flush>
          <ol className="divide-y">
            {versions.map((v, i) => (
              <li key={v.id} className="px-4 py-3 text-sm sm:px-5"><span className="flex items-center justify-between gap-2"><span className="font-medium">Version {v.version}</span>{i === 0 ? <Status tone="success">Live</Status> : <Confirm title={`Load version ${v.version} into the draft?`} body="Your current draft is replaced. The live calendar does not change until you publish." action="Load version" onConfirm={() => run(() => restoreVersion(v.id))} trigger={<Button variant="link" size="sm" className="h-auto p-0" disabled={pending}>Load into draft</Button>} />}</span><span className="block text-muted-foreground">{v.note}</span><span className="block text-xs text-muted-foreground">{fmtDateTime(v.publishedAt)}, {v.publishedByName}, {v.count} events</span></li>
            ))}
          </ol>
        </Panel>
      </div>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing === "new" ? "Add event" : "Edit event"}</DialogTitle><DialogDescription>Saved to the draft only.</DialogDescription></DialogHeader>
          {editing && <EventForm event={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
