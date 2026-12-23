import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

const LABEL = { pdf: "PDF", xlsx: "Excel", csv: "CSV", png: "Image" };
/** Download links for a report, carrying the page's current filters. */
export function Downloads({ kind, formats, params = {}, size = "sm" }: { kind: string; formats: (keyof typeof LABEL)[]; params?: Record<string, string | undefined>; size?: "sm" | "xs" }) {
  return (
    <>
      {formats.map((format) => {
        const q = new URLSearchParams(Object.entries({ ...params, format } as Record<string, string | undefined>).filter((e): e is [string, string] => !!e[1]));
        return <Button key={format} asChild variant="outline" size={size}><a href={`/api/export/${kind}?${q}`} download><Download /> <span><span className="sr-only">Download </span>{LABEL[format]}</span></a></Button>;
      })}
    </>
  );
}
