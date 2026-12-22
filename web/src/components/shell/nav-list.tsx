"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { NavGroup } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { ICONS } from "./icons";

/** The longest matching link wins, so /department stays quiet on /department/timetables. */
export function useActiveHref(groups: NavGroup[]): string | undefined {
  const path = usePathname();
  return groups.flatMap((g) => g.items).filter((i) => !i.external && (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

export function NavList({ groups, collapsed = false, counts = {}, onNavigate }: { groups: NavGroup[]; collapsed?: boolean; counts?: Record<string, number>; onNavigate?: () => void }) {
  const active = useActiveHref(groups);
  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
      {groups.map((group) => (
        <div key={group.label} className="mb-5">
          <h2 className={cn("mb-1 px-2.5 text-xs font-semibold tracking-normal text-sidebar-muted", collapsed && "sr-only")}>{group.label}</h2>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = ICONS[item.icon];
              const isActive = item.href === active;
              const count = counts[item.href];
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  {...(item.external ? { target: "_blank", rel: "noreferrer", prefetch: false } : {})}
                  aria-current={isActive ? "page" : undefined}
                  className={cn("flex min-h-9 items-center gap-3 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors", collapsed && "justify-center px-0", isActive ? "bg-sidebar-active font-semibold text-sidebar-active-foreground shadow-[0_2px_6px_rgb(0_0_0/0.28)]" : "text-sidebar-foreground hover:bg-sidebar-hover")}
                >
                  <Icon aria-hidden className="size-[1.125rem] shrink-0" />
                  <span className={cn("flex-1", collapsed && "sr-only")}>{item.label}{item.external && <span className="sr-only"> (opens the official MIS in a new tab)</span>}</span>
                  {!!count && <span className={cn("rounded-full bg-brass-line px-1.5 text-xs font-semibold text-[#1c1a19] tabular-nums", collapsed && "sr-only")}>{count}<span className="sr-only"> pending</span></span>}
                </Link>
              );
              return <li key={item.label}>{collapsed ? <Tooltip><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right">{item.label}</TooltipContent></Tooltip> : link}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
