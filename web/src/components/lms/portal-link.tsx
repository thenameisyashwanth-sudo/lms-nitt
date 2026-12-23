import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens another team's own app in a new tab. Shows nothing until its address is set. */
export const PortalLink = ({ href, label }: { href: string | null; label: string }) => href && <Button asChild variant="outline" size="sm"><a href={href} target="_blank" rel="noreferrer">{label} <ExternalLink aria-hidden /><span className="sr-only"> (opens in a new tab)</span></a></Button>;
