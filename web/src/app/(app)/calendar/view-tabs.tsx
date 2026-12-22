"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

export function CalendarView({ value }: { value: "month" | "list" }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const go = (view: string) => { const p = new URLSearchParams(params); if (view === "month") p.delete("view"); else p.set("view", view); router.replace(`${path}${p.size ? `?${p}` : ""}`, { scroll: false }); };
  return (
    <div role="group" aria-label="Calendar view" className="inline-flex rounded-md border bg-card p-0.5">
      {(["month", "list"] as const).map((v) => <button key={v} type="button" aria-pressed={value === v} onClick={() => go(v)} className={cn("h-8 rounded px-4 text-sm font-medium", value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{v === "month" ? "Month" : "List"}</button>)}
    </div>
  );
}
