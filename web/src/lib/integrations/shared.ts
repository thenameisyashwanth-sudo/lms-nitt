import "server-only";
import type { z } from "zod";

export type IntegrationSystem = "Common database" | "MIS" | "Timetable" | "PhD system";

/** Thrown when an external system cannot answer. Panels turn it into a friendly message with a retry. */
export class IntegrationError extends Error {
  constructor(public system: IntegrationSystem, message: string) {
    super(message);
    this.name = "IntegrationError";
  }
}

export interface HealthReport {
  ok: boolean;
  checkedAt: string;
  message: string;
}

/** Minimal JSON client shared by the http adapters. See docs/INTEGRATION_CONTRACTS.md. */
export function createHttpClient(system: IntegrationSystem, baseUrl?: string, apiKey?: string) {
  return async function request<T>(path: string, schema: z.ZodType<T>, init: { method?: string; body?: unknown } = {}): Promise<T> {
    if (!baseUrl) throw new IntegrationError(system, `${system} address is not configured`);
    let res: Response;
    try {
      res = await fetch(new URL(path.replace(/^\//, ""), baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`), {
        method: init.method ?? "GET",
        headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
    } catch {
      throw new IntegrationError(system, `${system} did not respond`);
    }
    if (!res.ok) throw new IntegrationError(system, `${system} answered with status ${res.status}`);
    const parsed = schema.safeParse(await res.json().catch(() => undefined));
    if (!parsed.success) throw new IntegrationError(system, `${system} sent data in an unexpected format`);
    return parsed.data;
  };
}
