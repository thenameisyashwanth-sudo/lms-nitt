import "server-only";
import { istParts } from "./dates";

const startedAt = Date.now();

/** Current instant. In development, DEMO_DATE pins it (it still ticks) so demos land on a teaching day. */
export function now(): Date {
  const demo = process.env.NODE_ENV !== "production" ? process.env.DEMO_DATE : undefined;
  if (!demo) return new Date();
  const base = new Date(`${demo.length === 10 ? `${demo}T10:40` : demo}:00+05:30`);
  return new Date(base.getTime() + (Date.now() - startedAt));
}

export const nowIso = (): string => now().toISOString();
export const nowIst = () => istParts(now());
export const today = (): string => nowIst().date;
