import { notFound } from "next/navigation";
import { Sheet } from "./sheet";
import { DraftNote } from "@/components/lms/draft-note";
import { attempt } from "@/components/lms/integrated";
import { ErrorState, PageHeader, Panel } from "@/components/lms/page";
import { fmtLongDate } from "@/lib/dates";
import { campus } from "@/lib/integrations";
import { editWindow, findOwnSession } from "@/lib/services/attendance";
import { requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Take attendance" };

export default async function AttendanceSheet({ params }: PageProps<"/attendance-assistant/[session]">) {
  const v = await requireAccess("studentAttendance", "write");
  const key = decodeURIComponent((await params).session);
  const loaded = await attempt(async () => { const session = await findOwnSession(v, key); return { session, roster: session ? await campus.getRoster(session.offeringId) : [] }; });
  const crumbs = [{ label: "Attendance assistant", href: "/attendance-assistant" }];
  if (loaded.error) return <><PageHeader title="Take attendance" crumbs={crumbs} /><Panel><ErrorState system={loaded.error.system} message="The class list is not available. Note absentees on paper and try again shortly." /></Panel></>;
  const { session, roster } = loaded.data;
  if (!session) notFound();
  const [draft, window] = await Promise.all([store.attendanceDraft.get(key), editWindow(session.date)]);
  const locked = !window.open ? window.reason : draft?.status === "Entered in MIS" ? "You marked this session as entered in MIS, so it is locked here. To change it, move it back to pending." : null;
  return (
    <>
      <PageHeader title={`${session.code} ${session.name}`} crumbs={crumbs} source="Common database" description={`${session.classLabel}. ${fmtLongDate(session.date)}, ${session.start} to ${session.end}, ${session.room}.`} />
      <DraftNote />
      <Sheet sessionKey={key} userId={v.id} roster={roster} saved={draft ? { absentees: draft.absentees, updatedAt: draft.updatedAt } : null} locked={locked} />
    </>
  );
}
