import Link from "next/link";
import { CalendarPicker, CalendarView, type View } from "./view-tabs";
import { Downloads } from "@/components/lms/downloads";
import { EventList, MonthView } from "@/components/lms/calendar-views";
import { Filters } from "@/components/lms/filters";
import { EmptyState, Figures, PageHeader, Panel } from "@/components/lms/page";
import { SemesterGrid } from "@/components/lms/semester-grid";
import { Button } from "@/components/ui/button";
import { toEvents } from "@/lib/calendar-pdf";
import { today } from "@/lib/clock";
import { fmtDate } from "@/lib/dates";
import { cleanParams } from "@/lib/exports/reports";
import { can } from "@/lib/permissions";
import { requireAccess } from "@/lib/session";
import { getCalendar } from "@/lib/services/calendar";
import { currentSheet, getSheets, sheetName } from "@/lib/services/calendar-sheets";
import { EVENT_TYPES, type CalendarSheet, type EventSnapshot } from "@/lib/store";

export const metadata = { title: "Academic calendar" };

/** Where the session stands today, so nobody has to count. */
function Glance({ sheet, events, day }: { sheet: CalendarSheet; events: EventSnapshot[]; day: string }) {
  const total = sheet.days.filter((d) => d.workingDay !== null).length;
  const now = sheet.days.find((d) => d.date === day);
  const next = (type: string) => { const e = events.find((x) => x.type === type && x.endDate >= day); return e ? <span className="text-base">{fmtDate(e.startDate)}<span className="block text-sm font-normal text-muted-foreground">{e.title}</span></span> : <span className="text-base">None left</span>; };
  return <div className="mb-5"><Figures items={[{ label: "Working day today", value: now?.workingDay ? <>{now.workingDay} <span className="text-base font-normal text-muted-foreground">of {total}</span></> : <span className="text-base">{now ? "Not a working day" : "Outside this session"}</span> }, { label: "Working days left", value: sheet.days.filter((d) => d.workingDay !== null && d.date > day).length }, { label: "Next holiday", value: next("Holiday") }, { label: "Next assessment", value: next("Exam") }]} /></div>;
}

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const v = await requireAccess("calendar");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const [{ events: institute, version }, sheets, mine] = await Promise.all([getCalendar(), getSheets(), currentSheet(v)]);
  const sheet = q.c === "events" ? undefined : (sheets.find((s) => s.id === q.c) ?? mine);
  const events = sheet ? toEvents(sheet.days, sheet.id) : institute;
  const day = today();
  const [first, last] = sheet?.days.length ? [sheet.days[0].date, sheet.days.at(-1)!.date] : ["", "9"];
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month ?? "") ? q.month! : (day < first || day > last ? first : day).slice(0, 7);
  const views: View[] = sheet ? ["month", "semester", "list"] : ["month", "list"];
  const view = views.find((x) => x === q.view) ?? "month";
  const shown = events.filter((e) => (!q.type || e.type === q.type) && (!q.from || e.endDate >= q.from) && (!q.to || e.startDate <= q.to));
  const hrefFor = (m: string) => `/calendar?${new URLSearchParams({ ...(q.c ? { c: q.c } : {}), ...(q.type ? { type: q.type } : {}), month: m })}`;
  const write = can(v, "calendar", "write");
  return (
    <>
      <PageHeader title="Academic calendar" description={sheet ? `${sheetName(sheet)} session. Published ${fmtDate(sheet.publishedAt!)}.` : version ? `Institute events, version ${version.version}, published ${fmtDate(version.publishedAt)} by ${version.publishedByName}.` : "The calendar is not published yet."}
        actions={<>
          {sheet ? <><Button asChild variant="outline" size="sm"><a href={`/api/calendar/${sheet.id}?open=1`} target="_blank" rel="noreferrer">Open PDF</a></Button><Button asChild variant={write ? "outline" : "default"} size="sm"><a href={`/api/calendar/${sheet.id}`} download>Download PDF</a></Button></> : <Downloads kind="calendar" formats={["pdf", "xlsx"]} params={{ type: q.type, from: q.from, to: q.to }} />}
          {write && <><Button asChild variant="outline" size="sm"><Link href={sheet ? `/calendar/upload/${sheet.id}` : "/calendar/edit"}>{sheet ? "Edit this calendar" : "Edit events"}</Link></Button><Button asChild size="sm"><Link href="/calendar/upload">Upload calendar</Link></Button></>}
        </>} />
      {q.c && q.c !== "events" && sheet?.id !== q.c && <p role="status" className="mb-5 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">The calendar you opened was replaced or removed. This is the current one.</p>}
      {sheets.length > 0 && <div className="mb-5 space-y-2"><CalendarPicker value={sheet?.id ?? "events"} options={[...sheets.map((s) => ({ value: s.id, label: sheetName(s) })), { value: "events", label: "Institute events" }]} />{!mine && <p className="text-sm text-muted-foreground">There is no calendar for your programme and semester yet. You can open the others here.</p>}</div>}
      {sheet && !sheet.days.length ? <Panel><EmptyState title="This calendar is a PDF only" body="Open it or download it with the buttons above." /></Panel> : (
        <>
          {sheet && <Glance sheet={sheet} events={events} day={day} />}
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <CalendarView value={view} views={views} />
            {view !== "semester" && <Filters className="max-sm:w-full" fields={[{ name: "type", label: "Type", type: "select", options: EVENT_TYPES.map((t) => ({ value: t, label: t })) }, ...(view === "list" ? [{ name: "from", label: "From", type: "date" as const }, { name: "to", label: "To", type: "date" as const }] : [])]} />}
          </div>
          {sheet && view !== "list" && <p className="mb-3 text-sm text-muted-foreground">“Day” counts the working days of the session. The PDF is the official calendar.</p>}
          <Panel flush className="overflow-hidden">{view === "semester" ? <SemesterGrid days={sheet!.days} today={day} /> : view === "list" ? <EventList events={shown} /> : <MonthView month={month} today={day} events={shown} days={sheet?.days} hrefFor={hrefFor} />}</Panel>
        </>
      )}
    </>
  );
}
