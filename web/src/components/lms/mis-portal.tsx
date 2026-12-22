import "server-only";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { portals } from "@/lib/integrations";

/** Shown wherever a screen needs records that only MIS holds. */
export function MisPortal({ what = "These records are" }: { what?: string }) {
  return (
    <div className="flex flex-col items-center px-4 py-9 text-center">
      <p className="font-medium">{what} in MIS</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">Sign in to the institute MIS website to see them.</p>
      <Button asChild className="mt-4"><a href={portals.mis} target="_blank" rel="noreferrer">Open MIS <ExternalLink aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a></Button>
    </div>
  );
}
