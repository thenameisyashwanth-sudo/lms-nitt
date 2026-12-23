import "server-only";
import { nowIso } from "@/lib/clock";
import { IntegrationError } from "@/lib/integrations";

export interface HealthCheck { ok: boolean; checkedAt: string; message: string; ms: number | null }

/** Asks one connected system whether it is up. Never throws: a failure is a result here. */
export async function checkHealth(adapter: { health(): Promise<{ ok: boolean; checkedAt: string; message: string }> }): Promise<HealthCheck> {
  const began = performance.now();
  try {
    const h = await adapter.health();
    return { ...h, ms: Math.round(performance.now() - began) };
  } catch (e) {
    return { ok: false, checkedAt: nowIso(), message: e instanceof IntegrationError ? e.message : "The check failed", ms: null };
  }
}
