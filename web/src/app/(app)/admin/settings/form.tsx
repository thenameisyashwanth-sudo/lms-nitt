"use client";
import { useState } from "react";
import { saveSettings } from "@/app/actions/admin";
import { Panel } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Settings } from "@/lib/services/settings";

const NUMBERS = [
  { key: "attendanceEditDays", label: "Attendance edit window", unit: "extra days", help: "0 means faculty can edit a draft on the day of the class only.", min: 0, max: 30 },
  { key: "lowAttendance", label: "Low attendance warning", unit: "percent", help: "Students see a warning below this.", min: 50, max: 100 },
  { key: "maxUploadMb", label: "Largest upload", unit: "MB", help: "For learning materials. The server allows up to 25 MB.", min: 1, max: 25 },
] as const;
const SWITCHES = [{ key: "notifyMaterials", label: "New learning materials" }, { key: "notifyTimetable", label: "Timetable changes and moved days" }, { key: "notifyCalendar", label: "Academic calendar updates" }] as const;

export function SettingsForm({ settings }: { settings: Settings }) {
  const [s, setS] = useState(settings);
  const [pending, run] = useAction();
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveSettings(s)); }} className="space-y-5">
      <Panel title="Rules"><div className="space-y-5">{NUMBERS.map((n) => <div key={n.key} className="grid items-center gap-x-5 gap-y-1.5 sm:grid-cols-[1fr_10rem]"><div><Label htmlFor={n.key}>{n.label}</Label><p id={`${n.key}-help`} className="mt-0.5 text-sm text-muted-foreground">{n.help}</p></div><span className="flex items-center gap-2 text-sm text-muted-foreground"><Input id={n.key} type="number" required min={n.min} max={n.max} aria-describedby={`${n.key}-help`} value={s[n.key]} onChange={(e) => setS({ ...s, [n.key]: e.target.valueAsNumber || 0 })} className="w-20" />{n.unit}</span></div>)}</div></Panel>
      <Panel title="Notifications"><div className="space-y-3">{SWITCHES.map((n) => <div key={n.key} className="flex min-h-9 items-center justify-between gap-3"><Label htmlFor={n.key}>{n.label}</Label><Switch id={n.key} checked={s[n.key]} onCheckedChange={(c) => setS({ ...s, [n.key]: c })} /></div>)}</div></Panel>
      <Button disabled={pending}>Save settings</Button>
    </form>
  );
}
