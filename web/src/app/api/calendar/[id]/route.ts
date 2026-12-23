import { storage } from "@/lib/storage";
import { logActivity } from "@/lib/services/activity";
import { can } from "@/lib/permissions";
import { getViewer } from "@/lib/session";
import { store } from "@/lib/store";

/** The PDF exactly as the Dean uploaded it. `?open=1` shows it in the browser instead of downloading. */
export async function GET(request: Request, { params }: RouteContext<"/api/calendar/[id]">) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first", { status: 401 });
  const sheet = can(v, "calendar", "read") ? await store.calendarSheet.get((await params).id) : null;
  if (!sheet || (sheet.status !== "Published" && !can(v, "calendar", "write"))) return new Response("This calendar is not available", { status: 404 });
  const data = await storage.get(sheet.storageKey);
  if (!data) return new Response("The file is missing from storage. Ask the Dean's office to upload it again.", { status: 404 });
  const open = new URL(request.url).searchParams.get("open") === "1";
  if (!open) await logActivity(v, "Academic calendar", "Download", `downloaded the academic calendar for ${sheet.programmes}, ${sheet.session}`);
  // Safe to show in place: the upload was checked to be a PDF, and the type is fixed here.
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "application/pdf", "X-Content-Type-Options": "nosniff", "Content-Length": String(data.byteLength), "Cache-Control": "private, no-store", "Content-Disposition": `${open ? "inline" : "attachment"}; filename="${sheet.fileName.replace(/[^\w. -]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(sheet.fileName)}` } });
}
