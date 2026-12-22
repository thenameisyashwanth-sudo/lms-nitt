import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addDays, fmtLongDate, fmtRange, monthLabel, weekday } from "@/lib/dates";
import type { ShownEvent } from "@/lib/services/calendar-sheets";
import type { CalendarDay, EventSnapshot } from "@/lib/store";
import { cn } from "@/lib/utils";
import { TINT } from "./event-tint";
import { EmptyState, RowLink, StatusOf } from "./page";

export function MonthView({ month, today, events, days, hrefFor }: { month: string; today: string; events: EventSnapshot[]; /** Working day numbers, when the calendar has them */ days?: CalendarDay[]; hrefFor: (month: string) => string }) {
  const first = `${month}-01`;
  const start = addDays(first, -((weekday(first) + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = [0, 1, 2, 3, 4, 5].map((w) => cells.slice(w * 7, w * 7 + 7)).filter((w) => w.some((d) => d.startsWith(month)));
  const on = (d: string) => events.filter((e) => e.startDate <= d && d <= e.endDate);
  const numbers = new Map(days?.map((d) => [d.date, d.workingDay]));
  const inMonth = events.filter((e) => e.startDate.slice(0, 7) <= month && month <= e.endDate.slice(0, 7));
  return (
    <div>
      <div className="flex items-center justify-between border-b px-4 py-2.5 sm:px-5">
        <h2 className="font-display text-lg font-semibold" aria-live="polite">{monthLabel(month)}</h2>
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon-sm"><Link scroll={false} href={hrefFor(addDays(first, -1).slice(0, 7))} aria-label="Previous month"><ChevronLeft /></Link></Button>
          <Button asChild variant="outline" size="sm"><Link scroll={false} href={hrefFor(today.slice(0, 7))}>This month</Link></Button>
          <Button asChild variant="ghost" size="icon-sm"><Link scroll={false} href={hrefFor(addDays(first, 31).slice(0, 7))} aria-label="Next month"><ChevronRight /></Link></Button>
        </div>
      </div>
      <table className="w-full table-fixed border-collapse text-sm">
        <caption className="sr-only">Academic calendar, {monthLabel(month)}</caption>
        <thead><tr>{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <th key={d} scope="col" className="border-b py-1.5 text-xs font-medium text-muted-foreground">{d}</th>)}</tr></thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]} className="[&:last-child>td]:border-b-0">
              {week.map((d) => {
                const list = on(d);
                return (
                  <td key={d} className={cn("h-14 border-b border-l p-1 align-top first:border-l-0 sm:h-24", (!d.startsWith(month) || (days && weekday(d) % 6 === 0)) && "bg-muted/60", !d.startsWith(month) && "text-muted-foreground")}>
                    <time dateTime={d} aria-label={fmtLongDate(d)} className={cn("inline-grid size-6 align-top place-items-center rounded-full text-xs", d === today && "bg-brass-line font-bold text-[#1c1a19]")}>{Number(d.slice(8))}</time>
                    {numbers.get(d) && d.startsWith(month) && <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums max-sm:block max-sm:pl-1 max-sm:text-[0.6875rem] sm:float-right sm:pt-1 sm:pr-1"><span className="sr-only">Working </span>Day {numbers.get(d)}</span>}
                    {list.slice(0, 3).map((e) => <span key={e.id} title={e.title} className={cn("mt-0.5 block truncate rounded-sm px-1 text-xs max-sm:h-1.5 max-sm:text-[0px]", TINT[e.type])}>{e.title}</span>)}
                    {list.length > 3 && <span className="text-xs text-muted-foreground">{list.length - 3} more</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t sm:hidden">{inMonth.length ? <EventList events={inMonth} /> : <p className="px-4 py-5 text-sm text-muted-foreground">Nothing scheduled this month.</p>}</div>
    </div>
  );
}

export function EventList({ events, compact }: { events: ShownEvent[]; /** For dashboards: short rows that open the calendar */ compact?: boolean }) {
  if (!events.length) return <EmptyState title="Nothing to show" body="No events match. Clear the filters to see the full calendar." />;
  if (compact) return <ul className="divide-y">{events.map((e) => <RowLink key={e.id} href={`/calendar?${new URLSearchParams({ c: e.calendarId ?? "events", month: e.startDate.slice(0, 7) })}`} end={<StatusOf value={e.type} />}><span className="block font-medium">{e.title}</span><span className="block text-muted-foreground tabular-nums">{fmtRange(e.startDate, e.endDate)}{e.audience && `, ${e.audience}`}</span></RowLink>)}</ul>;
  return (
    <ul className="divide-y">
      {events.map((e) => (
        <li key={e.id} className={"flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm sm:px-5"}>
          <span className="min-w-0"><span className="block font-medium">{e.title}</span><span className="block text-muted-foreground tabular-nums">{fmtRange(e.startDate, e.endDate)}</span>{e.description && <span className="mt-0.5 block text-muted-foreground">{e.description}</span>}</span>
          <StatusOf value={e.type} />
        </li>
      ))}
    </ul>
  );
}
