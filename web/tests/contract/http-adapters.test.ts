import { afterEach, describe, expect, it, vi } from "vitest";
import { createHttpCampus } from "@/lib/integrations/campus/http";
import { createHttpMis } from "@/lib/integrations/mis/http";
import { createHttpPhd } from "@/lib/integrations/phd/http";
import { createHttpTimetable } from "@/lib/integrations/timetable/http";
import { SYSTEMS, type Endpoint } from "./endpoints";

// The mocks keep their state in memory here, never in .data
vi.mock("@/lib/store/json-file", () => { let s: unknown; return { readJson: () => (s ? structuredClone(s) : undefined), writeJson: (_: string, v: unknown) => { s = structuredClone(v); } }; });
afterEach(() => vi.unstubAllGlobals());

const BASE = "https://system.test/lms/v1";
const adapters = { "Common database": createHttpCampus(BASE, "key"), MIS: createHttpMis(BASE, "key"), Timetable: createHttpTimetable(BASE, "key"), "PhD system": createHttpPhd(BASE, "key") } as Record<string, unknown>;

for (const [name, { rows, mock }] of Object.entries(SYSTEMS)) {
  describe(`${name} over http`, () => {
    it.each((rows as Endpoint<unknown>[]).map((r) => [r.http, r] as const))("%s", async (http, row) => {
      const payload = await row.call(mock);
      const fetch = vi.fn(async (...args: [URL, RequestInit]) => { void args; return Response.json(payload); });
      vi.stubGlobal("fetch", fetch);
      // The adapter asks for the documented address and accepts exactly what the document shows.
      expect(await row.call(adapters[name])).toEqual(payload);
      const [url, init] = fetch.mock.calls[0];
      expect(String(url)).toBe(BASE + row.path);
      expect(init.method).toBe(http.split(" ")[0]);
      expect(new Headers(init.headers).get("authorization")).toBe("Bearer key");
      expect(init.body ? JSON.parse(init.body as string) : undefined).toEqual(row.body);
    });
  });
}

describe("when a system misbehaves", () => {
  const campus = createHttpCampus(BASE);
  it.each([
    ["is down", async () => { throw new TypeError("fetch failed"); }, /did not respond/],
    ["answers with an error", async () => new Response("", { status: 500 }), /status 500/],
    ["sends another shape", async () => Response.json([{ id: 7 }]), /unexpected format/],
    ["sends a web page", async () => new Response("<html>"), /unexpected format/],
  ])("%s: the panel gets one clear error", async (_, reply, message) => {
    vi.stubGlobal("fetch", vi.fn(reply));
    await expect(campus.listDepartments()).rejects.toThrow(message);
  });
  it("has no address", async () => { await expect(createHttpCampus().listDepartments()).rejects.toThrow(/not configured/); });
});
