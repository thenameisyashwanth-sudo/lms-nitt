"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export interface DayLineItem { key: string; start: string; end: string; code: string; title: string; detail: string; href?: string; action?: string; status?: string }
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const FROM = 8 * 60 + 15;
const TO = 17 * 60 + 25;
const at = (m: number) => ((m - FROM) / (TO - FROM)) * 100;

/**
 * The working day drawn to scale, with a brass marker at the current time.
 * On phones it becomes a list, because a scaled strip would be too narrow to read.
 */
export function DayLine({ items, nowTime, live = true }: { items: DayLineItem[]; nowTime: string; live?: boolean }) {
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    if (!live) return;
    const began = Date.now();
    const t = setInterval(() => setPassed(Math.floor((Date.now() - began) / 60_000)), 15_000);
    return () => clearInterval(t);
  }, [live]);
  const current = live ? minutes(nowTime) + passed : -1;
  const label = `${String(Math.floor(current / 60)).padStart(2, "0")}:${String(current % 60).padStart(2, "0")}`;
  const state = (i: DayLineItem) => (current >= minutes(i.start) && current < minutes(i.end) ? "now" : current >= minutes(i.end) && live ? "done" : "later");
  const inDay = live && current >= FROM && current <= TO;

  return (
    <div>
      <div className="relative hidden h-39 lg:block">
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-6 border-t">
          {Array.from({ length: 9 }, (_, i) => 9 + i).map((h) => <span key={h} className="absolute top-0 -translate-x-1/2 pt-1 text-xs text-muted-foreground tabular-nums before:absolute before:-top-1 before:left-1/2 before:h-1 before:w-px before:bg-border" style={{ left: `${at(h * 60)}%` }}>{h}:00</span>)}
        </div>
        <ol>
          {items.map((i) => {
            const s = state(i);
            return (
              <li key={i.key} className={cn("absolute top-6 bottom-8 flex flex-col overflow-hidden rounded-md border px-2 py-1.5", s === "now" ? "border-primary bg-primary text-primary-foreground shadow-lift" : s === "done" ? "bg-muted text-muted-foreground" : "border-sidebar-active-foreground/20 bg-sidebar-active text-sidebar-active-foreground")} style={{ left: `${at(minutes(i.start))}%`, width: `calc(${at(minutes(i.end)) - at(minutes(i.start))}% - 3px)` }}>
                <span className="truncate text-sm font-semibold" title={i.title}>{i.code}</span>
                <span className="truncate text-xs tabular-nums">{i.start}</span>
                <span className="line-clamp-2 text-xs leading-tight">{i.detail}</span>
                {i.href && <Link href={i.href} className="mt-auto truncate text-xs font-semibold underline underline-offset-2 after:absolute after:inset-0" aria-label={`${i.action}: ${i.code}, ${i.start}`}>{i.status ?? i.action}</Link>}
              </li>
            );
          })}
        </ol>
        {inDay && <div aria-hidden className="absolute top-0 h-6 w-0.5 bg-brass-line" style={{ left: `${at(current)}%` }}><span className="absolute top-31 left-0 h-2.5 w-0.5 bg-brass-line" /><span className="absolute top-0 left-1/2 -translate-x-1/2 rounded-sm bg-brass-line px-1.5 text-xs font-semibold text-[#1c1a19] tabular-nums">{label}</span></div>}
      </div>

      <ol className="space-y-1.5 lg:hidden">
        {items.map((i) => {
          const s = state(i);
          return (
            <li key={i.key} className={cn("relative flex min-h-14 items-center gap-3 rounded-md border px-3 py-2", s === "now" ? "border-primary bg-primary text-primary-foreground" : s === "done" ? "bg-muted text-muted-foreground" : "bg-card")}>
              <span className="w-11 shrink-0 text-sm font-semibold tabular-nums">{i.start}</span>
              <span className="min-w-0 flex-1 text-sm"><span className="block truncate font-medium">{i.code} {i.title}</span><span className="block truncate text-xs">{i.detail}</span></span>
              {s === "now" && <span className="rounded-sm bg-brass-line px-1.5 text-xs font-semibold text-[#1c1a19]">Now</span>}
              {i.href && <Link href={i.href} className="text-sm font-semibold underline underline-offset-2 after:absolute after:inset-0" aria-label={`${i.action}: ${i.code}, ${i.start}`}>{i.status ?? i.action}</Link>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
