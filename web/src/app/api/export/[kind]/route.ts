import { IntegrationError, portals } from "@/lib/integrations";
import { renderPdf } from "@/lib/exports/pdf";
import { REPORT_KINDS, buildReport, cleanParams, stamp, type ReportKind } from "@/lib/exports/reports";
import { toCsv, toXlsx } from "@/lib/exports/sheet";
import { timetableImage } from "@/lib/exports/timetable-image";
import { logActivity } from "@/lib/services/activity";
import { getViewer } from "@/lib/session";

const TYPES = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv; charset=utf-8" } as const;

export async function GET(request: Request, { params }: RouteContext<"/api/export/[kind]">) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first", { status: 401 });
  const { kind } = await params;
  if (!REPORT_KINDS.includes(kind as ReportKind)) return new Response("Unknown report", { status: 404 });
  const query = cleanParams(new URL(request.url).searchParams);
  const format = query.format ?? "pdf";
  try {
    const report = await buildReport(v, kind as ReportKind, query);
    const at = stamp();
    const headers = { "Cache-Control": "private, no-store", "Content-Disposition": `${query.view === "1" ? "inline" : "attachment"}; filename="${report.file.replace(/[^a-z0-9.-]+/g, "-")}.${format}"` };
    await logActivity(v, "Reports", "Export", `downloaded “${report.title}” as ${format.toUpperCase()}`);
    if (format === "png" && report.timetable) return timetableImage(report.timetable, report.subtitle, at, headers);
    if (format === "csv") return new Response(toCsv(report), { headers: { ...headers, "Content-Type": TYPES.csv } });
    if (format === "xlsx") return new Response(new Uint8Array(toXlsx(report, at, v.name)), { headers: { ...headers, "Content-Type": TYPES.xlsx } });
    if (format === "pdf") return new Response(new Uint8Array(await renderPdf(report, at, v.name)), { headers: { ...headers, "Content-Type": TYPES.pdf } });
    return new Response("Unknown format", { status: 400 });
  } catch (e) {
    if (e instanceof IntegrationError && e.system === "MIS") return new Response(`This report is in MIS: ${portals.mis}`, { status: 503 });
    if (e instanceof IntegrationError) return new Response(`${e.system} is not responding. Try again in a minute.`, { status: 503 });
    throw e;
  }
}
