import { DAY_NAMES } from "@/lib/dates";
import type { Timetable } from "@/lib/integrations/timetable/types";
import { cn } from "@/lib/utils";

/** Week grid on wide screens, one list per day on phones. */
export function TimetableGrid({ data, today }: { data: Timetable; today?: number }) {
  const days = [1, 2, 3, 4, 5];
  const at = (d: number, s: number) => data.entries.filter((e) => e.day === d && e.slot === s);
  const byClass = new Set(data.entries.map((e) => e.classId)).size > 1;
  return (
    <>
      <div className="hidden overflow-x-auto lg:block" role="region" aria-label="Weekly timetable" tabIndex={0}>
        <table className="w-full table-fixed border-collapse text-sm">
          <caption className="sr-only">{data.title}, {data.version.semesterLabel}</caption>
          <thead><tr className="bg-muted text-muted-foreground"><th scope="col" className="w-28 border-b px-4 py-2 text-left font-medium">Day</th>{data.slots.map((s) => <th key={s.index} scope="col" className="border-b border-l px-2 py-2 text-left text-xs font-medium">{s.start}<br />to {s.end}</th>)}</tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d} className={cn("[&:last-child>*]:border-b-0", d === today && "bg-brass-soft/50")}>
                <th scope="row" className={cn("border-b px-4 py-3 text-left align-top font-medium", d === today && "text-brass")}>{DAY_NAMES[d]}{d === today && <span className="block text-xs font-normal">Today</span>}</th>
                {data.slots.map((s) => (
                  <td key={s.index} className="h-18 border-b border-l p-1 align-top">
                    {at(d, s.index).map((e) => (
                      <div key={e.offeringId} className="h-full rounded-lg bg-sidebar-active px-2.5 py-2 text-sidebar-active-foreground" title={`${e.name}, ${byClass ? e.classLabel : e.facultyName}`}>
                        <span className="block font-semibold">{e.code}</span><span className="block text-xs">{e.room}</span>
                        <span className="block truncate text-xs">{byClass ? e.classLabel.replace(/^(\S+) (\S+), Semester (\d+), Section (\w)$/, "$1, sem $3 $4") : e.facultyName.replace("Dr. ", "")}</span>
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="divide-y lg:hidden">
        {days.map((d) => (
          <section key={d} className="px-4 py-3.5">
            <h3 className={cn("mb-2 text-sm font-semibold", d === today && "text-brass")}>{DAY_NAMES[d]}{d === today && ", today"}</h3>
            <ul className="space-y-2">
              {data.slots.flatMap((s) => at(d, s.index).map((e) => <li key={`${s.index}${e.offeringId}`} className="flex gap-3 text-sm"><span className="w-11 shrink-0 font-medium tabular-nums">{s.start}</span><span className="min-w-0"><span className="block font-medium">{e.code} {e.name}</span><span className="block text-xs text-muted-foreground">{e.room}, {byClass ? e.classLabel : e.facultyName}</span></span></li>))}
              {!data.entries.some((e) => e.day === d) && <li className="text-sm text-muted-foreground">No classes</li>}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
