import { DAY_NAMES, fmtLongDate, monthLabel, weekday } from "@/lib/dates";
import type { CalendarDay } from "@/lib/store/types";
import { cn } from "@/lib/utils";
import { TINT } from "./event-tint";

/** The whole session on one sheet: a column per month and a row per date, like the printed calendar. */
export function SemesterGrid({ days, today, onPick, flagged }: { days: CalendarDay[]; today?: string; onPick?: (d: CalendarDay) => void; flagged?: Set<string> }) {
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))];
  const byDate = new Map(days.map((d) => [d.date, d]));
  return (
    <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="Full semester calendar">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Dates down the side, months across. Numbers on the right are working days.</caption>
        <thead><tr><th scope="col" className="sticky left-0 z-10 w-10 border-r border-b bg-card"><span className="sr-only">Date</span></th>{months.map((m) => <th key={m} scope="col" className="min-w-36 border-b border-l px-2 py-2 text-left font-semibold first:border-l-0">{monthLabel(m)}</th>)}</tr></thead>
        <tbody>
          {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((n) => (
            <tr key={n}>
              <th scope="row" className="sticky left-0 z-10 border-r border-b bg-card text-center align-top font-medium tabular-nums"><span className="block py-1.5">{Number(n)}</span></th>
              {months.map((m) => {
                const d = byDate.get(`${m}-${n}`);
                if (!d) return <td key={m} className="border-b border-l bg-muted/60" />;
                const weekend = weekday(d.date) % 6 === 0;
                const body = (
                  <>
                    <span className="flex items-baseline justify-between gap-2"><span className={cn("text-xs", weekend || d.type === "Holiday" ? "text-destructive" : "text-muted-foreground")}>{DAY_NAMES[weekday(d.date)].slice(0, 3)}</span>{d.workingDay !== null && <span className="text-xs font-semibold tabular-nums"><span className="sr-only">Working </span>Day {d.workingDay}</span>}</span>
                    {d.title && <span className={cn("mt-0.5 block rounded-sm px-1 py-0.5 text-xs leading-snug", d.type && TINT[d.type])}>{d.title}</span>}
                  </>
                );
                return (
                  <td key={m} className={cn("h-9 border-b border-l p-0 align-top", weekend && "bg-muted/60", d.date === today && "outline-2 -outline-offset-2 outline-brass-line", flagged?.has(d.date) && "bg-warning-soft")}>
                    {onPick ? <button type="button" onClick={() => onPick(d)} aria-label={`Edit ${fmtLongDate(d.date)}${d.workingDay ? `, working day ${d.workingDay}` : ""}${d.title ? `, ${d.title}` : ""}`} className="flex h-full min-h-9 w-full flex-col items-stretch justify-start px-2 py-1 text-left hover:bg-secondary">{body}</button> : <div className="px-2 py-1">{d.date === today && <span className="sr-only">Today. </span>}{body}</div>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
