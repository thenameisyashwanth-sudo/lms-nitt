import { Brand, BrandMark } from "@/components/brand";
import { attempt } from "@/components/lms/integrated";
import { Shell } from "@/components/shell/shell";
import { misInLms, portals } from "@/lib/integrations";
import { navFor } from "@/lib/nav";
import { can } from "@/lib/permissions";
import { getPhoto } from "@/lib/services/photo";
import { getStudentRecord, hasRole, requireViewer, roleLabel } from "@/lib/session";
import { store } from "@/lib/store";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const v = await requireViewer();
  const isStudent = hasRole(v, "STUDENT") && !!v.misId;
  const [unread, pending, record, photo] = await Promise.all([
    store.notification.find({ userId: v.id, readAt: null }, { limit: 50 }),
    can(v, "studentAttendance", "write") && v.misId ? store.attendanceDraft.find({ facultyId: v.misId, status: "Not yet in MIS" }) : [],
    isStudent ? attempt(() => getStudentRecord(v.misId!)) : null,
    getPhoto(v),
  ]);
  const groups = navFor({ roles: v.roles, view: v.view, active: v.active_roles, programme: record?.data?.programme ?? v.programme, misUrl: portals.mis, misInLms });
  return (
    <Shell brand={<Brand />} brandMark={<BrandMark className="mx-auto rounded-full bg-white p-px ring-2 ring-white" />} groups={groups} counts={{ "/pending-mis": pending.length }} unread={unread.length} user={{ name: v.name, email: v.email, role: roleLabel(v), photo: photo.url }} view={v.canSwitch ? v.view : null}>
      {children}
    </Shell>
  );
}
