import { ArrowLeftRight, Activity, BookOpen, Building2, CalendarDays, CalendarSync, ChartColumn, CircleCheck, ClipboardList, Clock, ExternalLink, FileChartColumn, FolderOpen, GraduationCap, House, Landmark, Link2, Plug, Presentation, Settings, ShieldCheck, UserRound, UserRoundCheck, UsersRound, type LucideIcon } from "lucide-react";
import type { IconName } from "@/lib/nav";

export const ICONS: Record<IconName, LucideIcon> = {
  home: House, user: UserRound, calendar: CalendarDays, clock: Clock, book: BookOpen, marks: ChartColumn, check: CircleCheck, folder: FolderOpen, project: Presentation,
  advisor: UserRoundCheck, activity: Activity, report: FileChartColumn, pending: ClipboardList, external: ExternalLink, building: Building2, move: CalendarSync, swap: ArrowLeftRight, link: Link2,
  shield: ShieldCheck, settings: Settings, plug: Plug, users: UsersRound, phd: GraduationCap, institute: Landmark,
};
