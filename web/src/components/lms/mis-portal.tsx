import "server-only";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { portals } from "@/lib/integrations";

/** Shown wherever a screen needs records that only MIS holds. */
export function MisPortal({ what = "These records are" }: { what?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <div>
        <p className="font-medium">{what} in MIS</p>
        <p className="mt-0.5 text-sm text-muted-foreground">Sign in to the institute MIS website to see them.</p>
      </div>
      <Button asChild variant="outline"><a href={portals.mis} target="_blank" rel="noreferrer">Open MIS <ExternalLink aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a></Button>
    </div>
  );
}
