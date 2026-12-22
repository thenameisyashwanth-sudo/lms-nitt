import { cn, initials } from "@/lib/utils";

/** A person's photo, or their initials until there is one. Decorative: the name always stands beside it. */
export function PersonPhoto({ name, url, className }: { name: string; url: string | null; className?: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- private or from another system, so it cannot go through the optimiser
    return <img src={url} alt="" className={cn("shrink-0 rounded-xl object-cover shadow-lift", className)} />;
  }
  return <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-xl bg-sidebar-active font-display font-semibold text-sidebar-active-foreground", className)}>{initials(name)}</span>;
}
