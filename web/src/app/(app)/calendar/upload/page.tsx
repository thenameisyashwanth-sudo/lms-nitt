import { UploadForm } from "./upload-form";
import { EmptyState, PageHeader, Panel, RowLink, StatusOf } from "@/components/lms/page";
import { fmtDateTime } from "@/lib/dates";
import { getSettings } from "@/lib/services/settings";
import { requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Upload a calendar" };

export default async function UploadCalendar() {
  await requireAccess("calendar", "write");
  const [sheets, { maxUploadMb }] = await Promise.all([store.calendarSheet.find({}, { orderBy: "createdAt", desc: true }), getSettings()]);
  return (
    <>
      <PageHeader title="Upload a calendar" crumbs={[{ label: "Academic calendar", href: "/calendar" }]} description="Upload the Academic Office PDF. The LMS fills in the working days, holidays and assessments for you to check." />
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <Panel title="Calendar PDF"><UploadForm maxMb={maxUploadMb} /></Panel>
        <Panel title="Your calendars">
          {sheets.length ? <ul className="divide-y">{sheets.map((s) => <RowLink key={s.id} href={`/calendar/upload/${s.id}`} end={<StatusOf value={s.status} />}><span className="block font-medium">{s.programmes || s.fileName}</span><span className="block text-muted-foreground">{s.session && `${s.session} session, `}{fmtDateTime(s.publishedAt ?? s.createdAt)}</span></RowLink>)}</ul> : <EmptyState title="No calendars yet" body="Each one you upload is listed here, with its drafts and older issues." />}
        </Panel>
      </div>
    </>
  );
}
