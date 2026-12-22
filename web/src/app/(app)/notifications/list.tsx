"use client";
import { CalendarDays, Clock, FolderOpen, Link2 } from "lucide-react";
import Link from "next/link";
import { markAllRead, markRead } from "@/app/actions/notifications";
import { EmptyState, PageHeader, Panel } from "@/components/lms/page";
import { useAction } from "@/components/lms/use-action";
import { Button } from "@/components/ui/button";
import { fmtDateTime } from "@/lib/dates";
import type { Notification } from "@/lib/store/types";
import { cn } from "@/lib/utils";

const ICON: Record<string, typeof Clock> = { Material: FolderOpen, Timetable: Clock, Calendar: CalendarDays, Guide: Link2 };

export function NotificationList({ items }: { items: Notification[] }) {
  const [pending, run] = useAction();
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader title="Notifications" description={unread ? `${unread} unread` : "You are up to date"} actions={unread > 0 && <Button variant="outline" size="sm" disabled={pending} onClick={() => run(markAllRead)}>Mark all as read</Button>} />
      <Panel flush>
        {items.length ? (
          <ul className="divide-y">
            {items.map((n) => {
              const Icon = ICON[n.kind] ?? Clock;
              return (
                <li key={n.id}>
                  <Link href={n.href} onClick={() => void markRead(n.id)} className={cn("flex items-start gap-3.5 px-4 py-3.5 text-sm hover:bg-accent/60 focus-visible:-outline-offset-2 sm:px-5", !n.readAt && "bg-brass-soft/45")}>
                    <Icon aria-hidden className="mt-0.5 size-4.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1"><span className={cn("block", !n.readAt && "font-semibold")}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span><span className="block text-muted-foreground">{n.body}</span><span className="mt-0.5 block text-xs text-muted-foreground">{fmtDateTime(n.createdAt)}</span></span>
                    {!n.readAt && <span aria-hidden className="mt-1.5 size-2 rounded-full bg-brass-line" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState title="No notifications yet" body="New materials, timetable changes and calendar updates appear here." />}
      </Panel>
    </>
  );
}
