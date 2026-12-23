/** Date helpers. Calendar dates travel as "YYYY-MM-DD", instants as ISO strings. Display is always IST. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const TZ = "Asia/Kolkata";

export function istParts(instant: Date): { date: string; time: string } {
  const shifted = new Date(instant.getTime() + 5.5 * 3600_000).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

export const isIsoDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export const weekday = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

/** 13 Oct 2026 */
export function fmtDate(date: string): string {
  const [y, m, d] = date.slice(0, 10).split("-");
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Tuesday, 13 Oct 2026 */
export const fmtLongDate = (date: string): string => `${DAY_NAMES[weekday(date)]}, ${fmtDate(date)}`;

/** 13 Oct 2026, 10:42 (IST) from an instant */
export function fmtDateTime(iso: string): string {
  const { date, time } = istParts(new Date(iso));
  return `${fmtDate(date)}, ${time}`;
}

export function fmtRange(start: string, end: string): string {
  return start === end ? fmtDate(start) : `${fmtDate(start)} to ${fmtDate(end)}`;
}

export const monthLabel = (ym: string): string => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
