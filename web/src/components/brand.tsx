import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { cn } from "@/lib/utils";

/** The official logo goes in public/brand/nitt-logo.svg. Until then this neutral slot holds its place. */
const hasLogo = () => existsSync(path.join(process.cwd(), "public", "brand", "nitt-logo.svg"));

export function BrandMark({ className }: { className?: string }) {
  if (hasLogo()) {
    // eslint-disable-next-line @next/next/no-img-element -- a fixed-size local SVG needs no optimisation
    return <img src="/brand/nitt-logo.svg" alt="" className={cn("size-9 shrink-0", className)} />;
  }
  return <span aria-hidden title="Official logo goes here" className={cn("size-9 shrink-0 rounded-md border border-dashed border-current opacity-50", className)} />;
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-3", className)}>
      <BrandMark />
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-[0.95rem] font-semibold text-white">NIT Tiruchirappalli</span>
        <span className="block truncate text-xs text-sidebar-muted">Learning Management System</span>
      </span>
    </span>
  );
}
