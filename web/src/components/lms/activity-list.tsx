import { fmtDate, istParts } from "@/lib/dates";
import type { Activity } from "@/lib/store";
import { EmptyState } from "./page";

/** Plain-language feed, grouped by day. */
export function ActivityList({ rows, own }: { rows: Activity[]; own?: boolean }) {
  if (!rows.length) return <EmptyState title="Nothing here yet" body={own ? "What you upload, save or change shows up here." : "No entries match these filters."} />;
  const days = Map.groupBy(rows, (a) => istParts(new Date(a.at)).date);
  return (
    <div className="divide-y">
      {[...days].map(([date, list]) => (
        <section key={date} className="grid gap-x-6 gap-y-2 px-4 py-4 sm:px-5 md:grid-cols-[8rem_1fr]">
          <h2 className="text-sm font-semibold tabular-nums">{fmtDate(date)}</h2>
          <ul className="space-y-2.5">
            {list.map((a) => <li key={a.id} className="flex gap-4 text-sm"><time dateTime={a.at} className="w-11 shrink-0 text-muted-foreground">{istParts(new Date(a.at)).time}</time><span className="min-w-0"><span className="block">{own ? "You" : <span className="font-medium">{a.userName}</span>} {a.message}</span><span className="block text-xs text-muted-foreground">{a.module}{!own && `, as ${a.role}`}</span></span></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
