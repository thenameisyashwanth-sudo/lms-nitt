import { hasRole, requireViewer } from "@/lib/session";
import { AdminHome, DeanHome, FacultyHome, HodHome, StudentHome } from "./home";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const v = await requireViewer();
  if (hasRole(v, "STUDENT")) return <StudentHome v={v} />;
  if (hasRole(v, "HOD")) return <HodHome v={v} />;
  if (hasRole(v, "FACULTY")) return <FacultyHome v={v} />;
  if (hasRole(v, "DEAN")) return <DeanHome v={v} />;
  return <AdminHome v={v} />;
}
