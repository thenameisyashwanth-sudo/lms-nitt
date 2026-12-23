"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { fieldClass } from "@/components/lms/filters";
import { cn } from "@/lib/utils";

const LABELS = { month: "Month", semester: "Full semester", list: "List" } as const;
export type View = keyof typeof LABELS;

function useGo() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  return (change: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, x] of Object.entries(change)) if (x) p.set(k, x); else p.delete(k);
    router.replace(`${path}${p.size ? `?${p}` : ""}`, { scroll: false });
  };
}

export function CalendarView({ value, views }: { value: View; views: View[] }) {
  const go = useGo();
  return (
    <div role="group" aria-label="Calendar view" className="inline-flex rounded-md border bg-card p-0.5">
      {views.map((v) => <button key={v} type="button" aria-pressed={value === v} onClick={() => go({ view: v === "month" ? null : v })} className={cn("h-8 rounded px-3 text-sm font-medium whitespace-nowrap sm:px-4", value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{LABELS[v]}</button>)}
    </div>
  );
}

export function CalendarPicker({ value, options }: { value: string; options: { value: string; label: string }[] }) {
  const go = useGo();
  return (
    <div className="flex min-w-0 flex-col gap-1 max-sm:w-full">
      <label htmlFor="calendar-picker" className="text-xs font-medium text-muted-foreground">Calendar</label>
      <select id="calendar-picker" value={value} onChange={(e) => go({ c: e.target.value, month: null, type: null, from: null, to: null })} className={cn(fieldClass, "w-full max-w-lg font-medium")}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </div>
  );
}
