import { CalendarEditor } from "./editor";
import { PageHeader } from "@/components/lms/page";
import { calendarChanges, getCalendar } from "@/lib/services/calendar";
import { requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Edit institute events" };

export default async function EditCalendar() {
  await requireAccess("calendar", "write");
  const [events, live, versions] = await Promise.all([store.calendarEvent.find({}, { orderBy: "startDate" }), getCalendar(), store.calendarVersion.find({}, { orderBy: "version", desc: true })]);
  const diff = calendarChanges(events, live.events);
  return (
    <>
      <PageHeader title="Edit institute events" crumbs={[{ label: "Academic calendar", href: "/calendar" }]} description="Changes stay in this draft until you publish them. Then everyone sees them and gets a notification." />
      <CalendarEditor events={events} state={Object.fromEntries([...diff.added.map((e) => [e.id, "New"]), ...diff.changed.map((e) => [e.id, "Edited"])])} removed={diff.removed.map((e) => e.title)} versions={versions.map(({ snapshot, ...v }) => ({ ...v, count: snapshot.length }))} />
    </>
  );
}
