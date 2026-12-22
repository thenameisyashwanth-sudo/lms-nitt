"use client";
import { X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const fieldClass = "h-9 rounded-md border border-input bg-card px-2.5 text-sm text-foreground";
export type FilterField = { name: string; label: string } & ({ type: "select"; options: { value: string; label: string }[]; allLabel?: string } | { type: "date"; /** Shown while the address has no value */ fallback?: string } | { type: "search"; placeholder?: string });

/** Filters live in the address, so a filtered page can be shared, bookmarked and exported. */
export function Filters({ fields, className }: { fields: FilterField[]; className?: string }) {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value); else next.delete(name);
    start(() => router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  const used = fields.some((f) => params.get(f.name));
  const clear = () => {
    const next = new URLSearchParams(params);
    fields.forEach((f) => next.delete(f.name));
    start(() => router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  return (
    <div role="group" aria-label="Filters" aria-busy={pending} className={cn("no-print flex flex-wrap items-end gap-3", className)}>
      {fields.map((f) => {
        const value = params.get(f.name) ?? "";
        const id = `filter-${f.name}`;
        return (
          <div key={f.name} className="flex min-w-0 flex-col gap-1 max-sm:w-[calc(50%-0.375rem)]">
            <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{f.label}</label>
            {f.type === "select" ? (
              <select id={id} value={value} onChange={(e) => set(f.name, e.target.value)} className={cn(fieldClass, "w-full max-w-64")}>
                <option value="">{f.allLabel ?? "All"}</option>
                {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === "date" ? (
              <input id={id} type="date" value={value || (f.fallback ?? "")} onChange={(e) => set(f.name, e.target.value)} className={cn(fieldClass, "w-full")} />
            ) : (
              <input id={id} key={value} type="search" defaultValue={value} placeholder={f.placeholder} onKeyDown={(e) => { if (e.key === "Enter") set(f.name, e.currentTarget.value.trim()); }} onBlur={(e) => { if (e.target.value.trim() !== value) set(f.name, e.target.value.trim()); }} className={cn(fieldClass, "w-full")} />
            )}
          </div>
        );
      })}
      {used && <Button type="button" variant="ghost" size="sm" onClick={clear} className="h-9"><X /> Clear</Button>}
    </div>
  );
}
