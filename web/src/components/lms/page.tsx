import { ChevronRight, CircleAlert, Inbox } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RetryButton } from "./retry-button";

export type Source = "Common database" | "MIS" | "Timetable" | "PhD system";

export function SourceLabel({ system }: { system: Source }) {
  return <span className="rounded-sm border bg-card px-1.5 py-px text-xs whitespace-nowrap text-muted-foreground">Source: {system}</span>;
}

export function PageHeader({ title, description, crumbs = [], actions, source }: { title: string; description?: React.ReactNode; crumbs?: { label: string; href: string }[]; actions?: React.ReactNode; source?: Source }) {
  return (
    <header className="mb-6">
      {crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2">
          <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
            {crumbs.map((c) => <li key={c.href} className="flex items-center gap-1"><Link href={c.href} className="hover:text-foreground hover:underline">{c.label}</Link><ChevronRight aria-hidden className="size-3.5" /></li>)}
            <li aria-current="page" className="truncate text-foreground">{title}</li>
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] leading-tight font-bold sm:text-[2rem]">{title}</h1>
          {(description || source) && <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{description && <span className="max-w-3xl">{description}</span>}{source && <SourceLabel system={source} />}</div>}
        </div>
        {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function Panel({ title, source, action, children, className, flush }: { title?: React.ReactNode; source?: Source; action?: React.ReactNode; children: React.ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card shadow-panel", flush && "overflow-hidden", className)}>
      {title && (
        <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2.5"><h2 className="font-display text-xl font-bold">{title}</h2>{source && <SourceLabel system={source} />}</div>
          {action}
        </div>
      )}
      <div className={cn(!flush && "p-4 sm:p-5")}>{children}</div>
    </section>
  );
}

export const TextLink = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="text-sm font-semibold text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">{children}</Link>;

/** A list row that opens the thing it describes. The whole row is the link. */
export const RowLink = ({ href, end, children }: { href: string; end?: React.ReactNode; children: React.ReactNode }) => (
  <li className="py-1 first:pt-0 last:pb-0">
    <Link href={href} className="group -mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
      <span className="min-w-0 flex-1">{children}</span>{end}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  </li>
);

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: { label: string; href: string } }) {
  return (
    <div className="flex flex-col items-center px-4 py-9 text-center">
      <Inbox aria-hidden className="mb-3 size-7 text-muted-foreground" strokeWidth={1.5} />
      <p className="font-medium">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <Button asChild variant="outline" size="sm" className="mt-4"><Link href={action.href}>{action.label}</Link></Button>}
    </div>
  );
}

export function ErrorState({ system, message }: { system: string; message?: string }) {
  return (
    <div role="alert" className="flex flex-col items-center px-4 py-9 text-center">
      <CircleAlert aria-hidden className="mb-3 size-7 text-warning" strokeWidth={1.5} />
      <p className="font-medium">{system} is not responding</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{message ?? "Your other pages still work. Try again in a minute."}</p>
      <RetryButton className="mt-4" />
    </div>
  );
}

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "brass";
const TONES: Record<Tone, string> = {
  neutral: "bg-muted text-muted-foreground", info: "bg-secondary text-secondary-foreground", success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning", danger: "bg-danger-soft text-destructive", brass: "bg-brass-soft text-brass",
};
export const Status = ({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) => <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", TONES[tone])}>{children}</span>;

const STATUS_TONE: Record<string, Tone> = {
  Published: "success", Draft: "warning", Archived: "neutral", Replaced: "neutral", "Not yet in MIS": "warning", "Entered in MIS": "success", Completed: "success", Taken: "success", "Not taken": "danger", Substitute: "info", Rescheduled: "brass",
  "Awaiting approval": "warning", "Changes requested": "danger", Approved: "info", Submitted: "success", Due: "warning", "Not started": "neutral", "In progress": "info", Held: "success", "Not held": "danger",
  Requested: "warning", Declined: "danger", Withdrawn: "neutral",
  Semester: "info", Exam: "danger", Holiday: "success", Event: "brass", "Guide allotted": "success", "Awaiting allotment": "warning",
};
export const StatusOf = ({ value }: { value: string }) => <Status tone={STATUS_TONE[value]}>{value}</Status>;

export function Details({ items, columns = 2 }: { items: [string, React.ReactNode][]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cn("grid gap-x-8 gap-y-4 text-sm", columns > 1 && "sm:grid-cols-2", columns === 3 && "lg:grid-cols-3")}>
      {items.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-muted-foreground">{k}</dt><dd className="mt-0.5 font-semibold break-words">{v || "Not recorded"}</dd></div>)}
    </dl>
  );
}

/** A row of figures that share one frame, so numbers read as a line and not as separate cards. */
export function Figures({ items }: { items: { label: string; value: React.ReactNode; href?: string; tone?: "warning" }[] }) {
  return (
    <dl className="grid grid-cols-2 overflow-hidden rounded-xl border bg-border gap-px shadow-panel [section_&]:shadow-none lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {items.map((i) => (
        <div key={i.label} className="relative flex flex-col-reverse justify-end bg-card has-[a:hover]:bg-muted max-lg:odd:last:col-span-2 px-4 py-3.5 sm:px-5">
          <dt className="text-sm text-muted-foreground">{i.href ? <Link href={i.href} className="after:absolute after:inset-0 hover:underline">{i.label}</Link> : i.label}</dt>
          <dd className={cn("font-display text-3xl font-bold tabular-nums", i.tone === "warning" && "text-warning")}>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Meter({ value, low, label }: { value: number; low: number; label: string }) {
  return (
    <div role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label} className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full", value < low ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, value)}%` }} />
      <span aria-hidden className="absolute inset-y-0 w-0.5 bg-foreground/60" style={{ left: `${low}%` }} />
    </div>
  );
}
