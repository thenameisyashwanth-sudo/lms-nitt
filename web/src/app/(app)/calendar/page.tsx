import Link from "next/link";
import { CalendarView } from "./view-tabs";
import { Downloads } from "@/components/lms/downloads";
import { EventList, MonthView } from "@/components/lms/calendar-views";
import { Filters } from "@/components/lms/filters";
import { PageHeader, Panel } from "@/components/lms/page";
import { Button } from "@/components/ui/button";
import { today } from "@/lib/clock";
import { fmtDate } from "@/lib/dates";
import { cleanParams } from "@/lib/exports/reports";
import { can } from "@/lib/permissions";
import { requireAccess } from "@/lib/session";
import { getCalendar } from "@/lib/services/calendar";
import { EVENT_TYPES } from "@/lib/store";

export const metadata = { title: "Academic calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const v = await requireAccess("calendar");
  const q = cleanParams(Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string"));
  const { events, version } = await getCalendar();
  const day = today();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month ?? "") ? q.month! : day.slice(0, 7);
  const list = q.view === "list";
  const shown = events.filter((e) => (!q.type || e.type === q.type) && (!q.from || e.endDate >= q.from) && (!q.to || e.startDate <= q.to));
  const hrefFor = (m: string) => `/calendar?${new URLSearchParams({ ...(q.type ? { type: q.type } : {}), month: m })}`;
  return (
    <>
      <PageHeader title="Academic calendar" description={version ? `Version ${version.version}, published ${fmtDate(version.publishedAt)} by ${version.publishedByName}.` : "The calendar is not published yet."}
        actions={<><Downloads kind="calendar" formats={["pdf", "xlsx"]} params={{ type: q.type, from: q.from, to: q.to }} />{can(v, "calendar", "write") && <Button asChild size="sm"><Link href="/calendar/edit">Edit calendar</Link></Button>}</>} />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <CalendarView value={list ? "list" : "month"} />
        <Filters fields={[{ name: "type", label: "Type", type: "select", options: EVENT_TYPES.map((t) => ({ value: t, label: t })) }, ...(list ? [{ name: "from", label: "From", type: "date" as const }, { name: "to", label: "To", type: "date" as const }] : [])]} />
      </div>
      <Panel flush>{list ? <EventList events={shown} /> : <MonthView month={month} today={day} events={shown} hrefFor={hrefFor} />}</Panel>
    </>
  );
}
