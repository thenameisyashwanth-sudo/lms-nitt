import "server-only";
import { cache } from "react";
import { store, type EventSnapshot } from "@/lib/store";

/** What everyone sees: the newest published version. Drafts in calendarEvent stay with the Dean. */
export const getCalendar = cache(async () => {
  const [latest] = await store.calendarVersion.find({}, { orderBy: "version", desc: true, limit: 1 });
  return { version: latest ?? null, events: [...(latest?.snapshot ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate)) };
});

/** TODO(confirm): a holiday on any published calendar is a holiday for every class. */
export const isHoliday = async (date: string): Promise<boolean> => (await getCalendar()).events.some((e) => e.type === "Holiday" && e.startDate <= date && date <= e.endDate) || (await store.calendarSheet.find({ status: "Published" })).some((s) => s.days.some((d) => d.date === date && d.type === "Holiday"));

const key = (e: EventSnapshot) => JSON.stringify([e.title, e.type, e.startDate, e.endDate, e.description]);
export function calendarChanges(working: EventSnapshot[], live: EventSnapshot[]) {
  const before = new Map(live.map((e) => [e.id, e]));
  const after = new Map(working.map((e) => [e.id, e]));
  return {
    added: working.filter((e) => !before.has(e.id)),
    changed: working.filter((e) => before.has(e.id) && key(before.get(e.id)!) !== key(e)),
    removed: live.filter((e) => !after.has(e.id)),
  };
}
export const toSnapshot = ({ id, title, type, startDate, endDate, description }: EventSnapshot): EventSnapshot => ({ id, title, type, startDate, endDate, description });
