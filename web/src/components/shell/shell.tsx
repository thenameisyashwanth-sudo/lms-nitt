"use client";
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu, Monitor, Moon, Search, Sun, UserRound } from "lucide-react";
import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { setView, signOutAction } from "@/app/actions/session";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { NavGroup } from "@/lib/nav";
import type { RoleView } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { ICONS } from "./icons";
import { NavList, useActiveHref } from "./nav-list";

/** Loaded the first time someone searches, to keep every page light. */
const CommandMenu = dynamic(() => import("./command-menu").then((m) => m.CommandMenu), { ssr: false });

interface ShellProps {
  brand: React.ReactNode;
  brandMark: React.ReactNode;
  groups: NavGroup[];
  counts: Record<string, number>;
  unread: number;
  user: { name: string; email: string; role: string };
  view: RoleView | null;
  children: React.ReactNode;
}

const COLLAPSE_KEY = "nitt-sidebar";
const subscribe = (cb: () => void) => { window.addEventListener("nitt-sidebar", cb); return () => window.removeEventListener("nitt-sidebar", cb); };
export const initials = (name: string) => name.replace(/^(Dr|Prof)\.\s*/, "").split(/\s+/).map((w) => w[0]).filter((c) => /[A-Za-z]/.test(c)).slice(0, 2).join("").toUpperCase();

function RoleSwitch({ view }: { view: RoleView }) {
  const [pending, start] = useTransition();
  const choose = (v: RoleView) => v !== view && start(() => setView(v));
  return (
    <div role="group" aria-label="Switch role" className={cn("mx-3 mt-3 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1", pending && "opacity-60")}>
      {([["teaching", "My Teaching"], ["department", "Department"]] as const).map(([v, label]) => (
        <button key={v} type="button" aria-pressed={view === v} disabled={pending} onClick={() => choose(v)} className={cn("min-h-8 rounded-md px-2 text-sm font-medium", view === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
          {label}
        </button>
      ))}
    </div>
  );
}

function UserMenu({ user }: { user: ShellProps["user"] }) {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex items-center gap-2 rounded-md p-1 hover:bg-accent">
          <Avatar aria-hidden className="size-8"><AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">{initials(user.name)}</AvatarFallback></Avatar>
          <span className="hidden pr-1 text-left leading-tight lg:block"><span className="block text-sm font-medium">{user.name}</span><span className="block text-xs text-muted-foreground">{user.role}</span></span>
          <span className="sr-only">Account menu<span className="lg:hidden"> for {user.name}</span></span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal"><span className="block text-sm font-medium">{user.name}</span><span className="block truncate text-xs text-muted-foreground">{user.email}</span></DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link href="/profile"><UserRound /> My profile</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          <DropdownMenuRadioItem value="light"><Sun className="size-4" /> Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon className="size-4" /> Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor className="size-4" /> Same as device</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOutAction()}><LogOut /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Shell({ brand, brandMark, groups, counts, unread, user, view, children }: ShellProps) {
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const [searchUsed, setSearchUsed] = useState(false);
  if (search && !searchUsed) setSearchUsed(true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setSearch((o) => !o); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const router = useRouter();
  const active = useActiveHref(groups);
  const collapsed = useSyncExternalStore(subscribe, () => localStorage.getItem(COLLAPSE_KEY) === "1", () => false);
  const toggle = () => { localStorage.setItem(COLLAPSE_KEY, collapsed ? "0" : "1"); window.dispatchEvent(new Event("nitt-sidebar")); };
  const bottom = groups.flatMap((g) => g.items).filter((i) => i.primary).slice(0, 4);

  return (
    <div className="flex min-h-dvh border-t-4 border-t-institute">
      <a href="#main" className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>

      <aside className={cn("no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex", collapsed ? "w-17" : "w-66")}>
        <Link href="/" className="flex h-16 items-center border-b border-sidebar-border px-4">{collapsed ? brandMark : brand}<span className="sr-only">{collapsed ? "NIT Tiruchirappalli LMS, dashboard" : ", dashboard"}</span></Link>
        {view && !collapsed && <RoleSwitch view={view} />}
        {/* Suspense lets React start each part of the frame separately, so a slow phone never freezes on all of it at once. */}
        <Suspense><NavList groups={groups} collapsed={collapsed} counts={counts} /></Suspense>
        <button type="button" onClick={toggle} aria-expanded={!collapsed} className={cn("m-3 flex min-h-9 items-center gap-3 rounded-md px-2.5 text-sm text-sidebar-muted hover:bg-muted hover:text-foreground", collapsed && "justify-center px-0")}>
          {collapsed ? <ChevronsRight aria-hidden className="size-4.5" /> : <ChevronsLeft aria-hidden className="size-4.5" />}
          <span className={cn(collapsed && "sr-only")}>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
        </button>
      </aside>

      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="left" className="w-72 gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="flex h-16 items-center border-b border-sidebar-border px-4 text-left">{brand}</SheetTitle>
          <SheetDescription className="sr-only">Main menu</SheetDescription>
          {view && <RoleSwitch view={view} />}
          <NavList groups={groups} counts={counts} onNavigate={() => setDrawer(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-card px-3 sm:px-6">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setDrawer(true)} aria-label="Open menu"><Menu /></Button>
          <span className="flex min-w-0 flex-1 items-center gap-2.5 md:hidden"><span className="[&_img]:size-8">{brandMark}</span><span className="truncate font-display text-lg font-semibold">NITT LMS</span></span>
          <button type="button" onClick={() => setSearch(true)} className="hidden h-9 w-full max-w-md items-center gap-2 rounded-md border border-input/60 bg-background px-3 text-sm text-muted-foreground hover:border-input md:flex">
            <Search aria-hidden className="size-4" /> <span className="flex-1 text-left">Search courses, materials and people</span> <kbd className="rounded border bg-card px-1.5 font-sans text-xs">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setSearch(true)} aria-label="Search"><Search /></Button>
            <Button variant="ghost" size="icon" className="relative" onClick={() => router.push("/notifications")} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
              <Bell />{unread > 0 && <span aria-hidden className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-brass-line px-1 text-[0.65rem] font-bold text-[#17202f]">{unread > 9 ? "9+" : unread}</span>}
            </Button>
            <Suspense><UserMenu user={user} /></Suspense>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[86rem] flex-1 px-4 pt-5 pb-28 outline-none sm:px-6 md:pt-7 md:pb-12">{children}</main>
      </div>

      <nav aria-label="Quick links" className="no-print fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${bottom.length}, 1fr)` }}>
          {bottom.map((item) => {
            const Icon = ICONS[item.icon];
            return <li key={item.label}><Link href={item.href} aria-current={item.href === active ? "page" : undefined} className={cn("flex h-15 flex-col items-center justify-center gap-1 text-xs", item.href === active ? "font-semibold text-primary" : "text-muted-foreground")}><Icon aria-hidden className="size-5" />{item.primary}</Link></li>;
          })}
        </ul>
      </nav>
      {searchUsed && <CommandMenu open={search} onOpenChange={setSearch} groups={groups} />}
    </div>
  );
}
