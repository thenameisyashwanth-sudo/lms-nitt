import { notFound } from "next/navigation";
import { Review } from "./review";
import { PageHeader } from "@/components/lms/page";
import { Button } from "@/components/ui/button";
import { requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Check the calendar" };

export default async function ReviewCalendar({ params }: PageProps<"/calendar/upload/[id]">) {
  await requireAccess("calendar", "write");
  const sheet = await store.calendarSheet.get((await params).id);
  if (!sheet) notFound();
  return (
    <>
      <PageHeader title="Check the calendar" crumbs={[{ label: "Academic calendar", href: "/calendar" }, { label: "Upload a calendar", href: "/calendar/upload" }]}
        description={sheet.status === "Published" ? "This calendar is live. Changes to a day show at once." : sheet.days.length ? "Compare it with the PDF. Select any day to correct it." : undefined}
        actions={<Button asChild variant="outline" size="sm"><a href={`/api/calendar/${sheet.id}?open=1`} target="_blank" rel="noreferrer">Open the PDF</a></Button>} />
      <Review key={sheet.id} sheet={sheet} />
    </>
  );
}
