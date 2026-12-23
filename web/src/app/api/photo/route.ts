import { photoKey } from "@/lib/services/photo";
import { getViewer } from "@/lib/session";
import { storage } from "@/lib/storage";

/** The signed-in person's own photo. Nobody can ask for someone else's. */
export async function GET() {
  const v = await getViewer();
  if (!v) return new Response("Sign in first", { status: 401 });
  const data = await storage.get(photoKey(v.id));
  if (!data) return new Response("No photo yet", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400" } });
}
