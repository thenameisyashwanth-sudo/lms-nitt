import "server-only";
import { IntegrationError } from "@/lib/integrations";
import { MisPortal } from "./mis-portal";
import { ErrorState, Panel, type Source } from "./page";

/** Loads data from another team's system. If that system is down, only this panel shows it. */
export async function attempt<T>(load: () => Promise<T>): Promise<{ data: T; error?: undefined } | { data?: undefined; error: IntegrationError }> {
  try {
    return { data: await load() };
  } catch (e) {
    if (e instanceof IntegrationError) return { error: e };
    throw e;
  }
}

export async function IntegratedPanel<T>({ system, load, children, ...panel }: { system: Source; load: () => Promise<T>; children: (data: T) => React.ReactNode } & Omit<React.ComponentProps<typeof Panel>, "children" | "source">) {
  const result = await attempt(load);
  return <Panel {...panel} flush={panel.flush && !result.error} source={system}>{result.error ? system === "MIS" ? <MisPortal /> : <ErrorState system={system} /> : children(result.data as T)}</Panel>;
}
