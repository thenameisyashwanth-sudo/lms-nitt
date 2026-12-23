"use client";
import { useState } from "react";
import { changeClass, loadChangeOptions } from "@/app/actions/class-changes";
import { fieldClass } from "@/components/lms/filters";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtLongDate } from "@/lib/dates";
import type { ChangeOptions } from "@/lib/services/class-changes";
import { CHANGE_KINDS, type ChangeKind } from "@/lib/store/types";
import { cn } from "@/lib/utils";

interface Session { key: string; date: string; start: string; code: string; name: string; classLabel: string; facultyName: string; room: string }
const KIND_LABEL: Record<ChangeKind, string> = { Cancelled: "Cancel the class", Moved: "Move it", "Room changed": "Change the room", Substitute: "Someone else teaches" };
const select = cn(fieldClass, "w-full");

export function ChangeClass({ session: s, week, today, direct, department }: { session: Session; week: { from: string; to: string }; today: string; /** The HOD's change counts at once */ direct: boolean; department: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ChangeKind | null>(null);
  const [date, setDate] = useState(s.date);
  const [slot, setSlot] = useState("");
  const [room, setRoom] = useState("");
  const [teacher, setTeacher] = useState("");
  const [reason, setReason] = useState("");
  const [loaded, setLoaded] = useState<{ date: string; options?: ChangeOptions; error?: string } | null>(null);
  const [pending, run] = useAction();
  // Options count only for the day they were loaded for.
  const shown = loaded?.date === date ? loaded : null;
  const options = shown?.options;
  const hour = options?.hours.find((h) => String(h.slot) === slot);

  async function load(day: string) {
    setDate(day); setSlot(""); setRoom("");
    if (!day) return;
    try {
      const r = await loadChangeOptions(s.key, day);
      setLoaded(r.ok ? { date: day, options: r.options } : { date: day, error: r.error });
    } catch { setLoaded({ date: day, error: "The free times did not load. Check your connection and try again." }); }
  }
  function start() {
    setKind(null); setTeacher(""); setReason(""); setLoaded(null); setOpen(true);
    void load(s.date);
  }
  const ready = !!kind && reason.trim().length >= 3 && (kind === "Cancelled" || (kind === "Moved" ? !!hour && !!room : kind === "Room changed" ? !!room : !!teacher));
  const send = () => run(() => changeClass({
    key: s.key, kind: kind!, reason,
    ...(kind === "Moved" ? { newDate: date, newSlot: Number(slot), newRoom: room } : kind === "Room changed" ? { newRoom: room } : kind === "Substitute" ? { substituteId: teacher } : {}),
  }), (r) => r.ok && setOpen(false));
  const id = (name: string) => `${name}-${s.key}`;
  const teachers = options?.teachers ?? [];

  return (
    <>
      <Button size="sm" variant="outline" aria-label={`Change ${s.code} at ${s.start}, ${s.classLabel}`} onClick={start}>Change</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Change {s.code} {s.name}</DialogTitle><DialogDescription>{fmtLongDate(s.date)}, {s.start}, {s.room}. {s.classLabel}, {s.facultyName}.</DialogDescription></DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) send(); }}>
            <div role="radiogroup" aria-label="What should change?" className="grid grid-cols-2 gap-2">
              {CHANGE_KINDS.map((k) => <label key={k} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-center text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring", kind === k ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-accent")}><input type="radio" name={id("kind")} value={k} checked={kind === k} onChange={() => { setKind(k); setTeacher(""); if (date !== s.date) void load(s.date); else { setSlot(""); setRoom(""); } }} className="sr-only" />{KIND_LABEL[k]}</label>)}
            </div>
            {kind === "Moved" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor={id("date")}>New day, in the same week</Label><Input id={id("date")} type="date" required min={week.from > today ? week.from : today} max={week.to} value={date} onChange={(e) => void load(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor={id("slot")}>New time</Label><select id={id("slot")} required disabled={!options} value={slot} onChange={(e) => { setSlot(e.target.value); setRoom(options?.hours.find((h) => String(h.slot) === e.target.value)?.rooms[0] ?? ""); }} className={select}><option value="" disabled>{options ? "Choose a free hour" : "Loading"}</option>{options?.hours.map((h) => <option key={h.slot} value={h.slot} disabled={!!h.busy}>{h.start} to {h.end}{h.busy ? ` (${h.busy})` : ""}</option>)}</select></div>
                {hour && <div className="space-y-1.5 sm:col-span-2"><Label htmlFor={id("room")}>Room, free at {hour.start}</Label><select id={id("room")} required value={room} onChange={(e) => setRoom(e.target.value)} className={select}>{hour.rooms.map((r) => <option key={r} value={r}>{r}{r === s.room ? " (usual room)" : ""}</option>)}</select></div>}
              </div>
            )}
            {kind === "Room changed" && <div className="space-y-1.5"><Label htmlFor={id("room")}>New room, free at {s.start}</Label><select id={id("room")} required disabled={!options} value={room} onChange={(e) => setRoom(e.target.value)} className={select}><option value="" disabled>{options ? "Choose a room" : "Loading"}</option>{options?.rooms.map((r) => <option key={r} value={r}>{r}</option>)}</select></div>}
            {kind === "Substitute" && <div className="space-y-1.5"><Label htmlFor={id("teacher")}>Who teaches? Only people free at {s.start} are listed</Label><select id={id("teacher")} required disabled={!options} value={teacher} onChange={(e) => setTeacher(e.target.value)} className={select}><option value="" disabled>{options ? "Choose a teacher" : "Loading"}</option><optgroup label="Your department">{teachers.filter((t) => t.departmentId === department).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup><optgroup label="Other departments">{teachers.filter((t) => t.departmentId !== department).map((t) => <option key={t.id} value={t.id}>{t.name}, {t.departmentId}</option>)}</optgroup></select></div>}
            {kind && kind !== "Cancelled" && shown?.error && <p role="alert" className="text-sm text-destructive">{shown.error}</p>}
            {kind && <div className="space-y-1.5"><Label htmlFor={id("reason")}>Reason</Label><Input id={id("reason")} required minLength={3} maxLength={200} placeholder="Attending a conference" value={reason} onChange={(e) => setReason(e.target.value)} /><p className="text-xs text-muted-foreground">{direct ? "The class sees this reason." : "Your HOD sees it now, and the class sees it once the change is approved."}</p></div>}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending || !ready}>{direct ? "Change class" : "Send request"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
