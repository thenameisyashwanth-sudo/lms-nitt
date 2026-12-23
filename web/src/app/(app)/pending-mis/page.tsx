import { PendingList } from "./list";
import { DraftNote } from "@/components/lms/draft-note";
import { Downloads } from "@/components/lms/downloads";
import { PageHeader } from "@/components/lms/page";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "lucide-react";
import { requireAccess } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Pending MIS updates" };

export default async function PendingMis() {
  const v = await requireAccess("studentAttendance", "write");
  const all = await store.attendanceDraft.find({ facultyId: v.misId ?? "" }, { orderBy: "id" });
  all.sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
  const pending = all.filter((d) => d.status === "Not yet in MIS");
  return (
    <>
      <PageHeader title="Pending MIS updates" description="Enter these in MIS, then mark them here so nothing is missed." actions={<>{pending.length > 0 && <Downloads kind="pending-mis" formats={["pdf", "xlsx"]} />}<Button asChild size="sm"><a href={process.env.MIS_PORTAL_URL ?? "https://misnew.nitt.edu/"} target="_blank" rel="noreferrer">Open MIS <ExternalLink /></a></Button></>} />
      <DraftNote />
      <PendingList pending={pending} entered={all.filter((d) => d.status === "Entered in MIS").reverse().slice(0, 30)} />
    </>
  );
}
