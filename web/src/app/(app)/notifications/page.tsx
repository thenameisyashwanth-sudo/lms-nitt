import { NotificationList } from "./list";
import { requireViewer } from "@/lib/session";
import { store } from "@/lib/store";

export const metadata = { title: "Notifications" };

export default async function Notifications() {
  const v = await requireViewer();
  return <NotificationList items={await store.notification.find({ userId: v.id }, { orderBy: "createdAt", desc: true, limit: 100 })} />;
}
