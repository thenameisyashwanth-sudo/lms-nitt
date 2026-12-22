import { addDays, isIsoDate, weekday } from "@/lib/dates";
import type { CalendarDay, EventType } from "@/lib/store/types";

/** Reads the Academic Office's calendar PDF: one column per month, one row per date, working days numbered in brackets. */
export interface TextItem { text: string; x: number; y: number; width: number; height: number }
export interface ReadCalendar { programmes: string; session: string; days: CalendarDay[] }

const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const HOLIDAY = /independence|republic day|gandhi|ganesh|chaturthi|diwali|deepavali|dussehra|vijaya|ayudh|christmas|nanak|milad|id-ul|eid|bakrid|muharram|pongal|holi\b|good friday|mahavir|bud+ha|tamil new year|may day|ram navami|janmash|krishna|onam|new year/i;
const FEST = /sportsfete|festember|nittfest|pragyan|fest\b|convocation|alumni/i;
const KEEP = /^(CCM|MIS|PAC|HOD|NITT|LMS|I|II|III|IV|V|VI|VII|VIII|IX|X)$/;
const PROPER = new Set([...MONTHS, "SPORTSFETE", "FESTEMBER", "NITTFEST", "PRAGYAN"]);

const middle = (t: TextItem) => t.x + t.width / 2;
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** The PDF is in capitals. Screens use sentence case, and names keep their capitals. */
export function tidyTitle(raw: string): string {
  const text = raw.replace(/\s*[–—]\s*(?=[IVX]+\b)/g, " ").replace(/\s*\/\s*/g, " / ").replace(/\s+/g, " ").trim();
  const name = HOLIDAY.test(text) || FEST.test(text);
  const words = text.replace(/[A-Za-z.]+/g, (w, at: number) => {
    if (KEEP.test(w) || /[a-z]/.test(w)) return w;
    return name || PROPER.has(w) || !/[A-Za-z0-9]/.test(text.slice(0, at)) ? capital(w) : w.toLowerCase();
  });
  return words.replace(/(\d)(St|Nd|Rd|Th)\b/g, (_, d: string, s: string) => d + s.toLowerCase());
}

function typeOf(title: string, offWithinTerm: boolean): EventType {
  if (FEST.test(title)) return "Event";
  if (HOLIDAY.test(title)) return "Holiday";
  if (/registration|hall ticket|submission/i.test(title)) return "Semester";
  if (/assessment|examination|\bexams?\b|cycle test/i.test(title)) return "Exam";
  return offWithinTerm ? "Holiday" : "Semester";
}

/** Joins the pieces of one cell, top to bottom. "1" and a raised "st" become "1st". */
function cellText(items: TextItem[]): string {
  const lines: TextItem[][] = [];
  for (const t of [...items].sort((a, b) => b.y - a.y)) {
    const line = lines.find((l) => l.some((o) => Math.abs(o.y - t.y) < 3.5));
    if (line) line.push(t); else lines.push([t]);
  }
  return lines.map((l) => l.sort((a, b) => a.x - b.x).reduce((s, t, i) => {
    const gap = i ? t.x - (l[i - 1].x + l[i - 1].width) : 0;
    return s + (i && gap > 0.8 ? " " : "") + t.text.trim();
  }, "")).join(" ");
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const iso = (year: number, month: number, day: number) => `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Returns null when the page is not laid out like the Academic Office calendar. A half-read calendar is worse than none. */
export function readCalendarText(all: TextItem[]): ReadCalendar | null {
  const items = all.filter((t) => t.text.trim());
  const heads = items.filter((t) => MONTHS.includes(t.text.trim().toUpperCase())).sort((a, b) => a.x - b.x);
  if (heads.length < 2 || heads.some((h) => Math.abs(h.y - heads[0].y) > 4)) return null;
  const top = heads[0].y;
  const title = cellText(items.filter((t) => t.y > top + 4 && /calendar|session|b\.?\s?tech|m\.?\s?tech|ph\.?\s?d/i.test(t.text)));
  const named = /calendar\s*\/?\s*(.+?)\s*\/\s*([A-Za-z]+\s+\d{4})\s+session/i.exec(title);
  const body = items.filter((t) => t.y < top - 2);

  // The weekday names mark where each month's date column is. Their order gives the date.
  const marks = body.flatMap((t) => { const m = /^(?:\d{1,2}\s*)?(SUN|MON|TUE|WED|THU|FRI|SAT)$/i.exec(t.text.trim()); return m ? [{ item: t, day: m[1].toUpperCase() }] : []; });
  const columns: { x: number; marks: typeof marks }[] = [];
  for (const m of marks) {
    const c = columns.find((k) => Math.abs(k.x - middle(m.item)) < 12);
    if (c) c.marks.push(m); else columns.push({ x: middle(m.item), marks: [m] });
  }
  columns.sort((a, b) => a.x - b.x);
  if (columns.length !== heads.length) return null;
  const inDateColumn = (t: TextItem) => columns.some((c) => Math.abs(c.x - middle(t)) < 9);

  // Dates share rows across the page, so the highest "7" in any date column is the top of row 7.
  const rowTop: number[] = [];
  for (let d = 1; d <= 31; d++) {
    const ys = body.filter((t) => new RegExp(`^${d}(\\s*[A-Z]{3})?$`, "i").test(t.text.trim()) && inDateColumn(t)).map((t) => t.y);
    if (!ys.length) return null;
    rowTop.push(Math.max(...ys));
  }
  if (rowTop.some((y, i) => i && y >= rowTop[i - 1])) return null;

  const months = heads.map((h) => MONTHS.indexOf(h.text.trim().toUpperCase()));
  if (months.some((m, i) => i && m !== (months[i - 1] + 1) % 12)) return null;
  const guess = Number(/\d{4}/.exec(named?.[2] ?? "")?.[0]) || new Date().getUTCFullYear();
  const yearOf = (start: number, i: number) => start + Math.floor((months[0] + i) / 12);
  const fits = (start: number) => columns.every((c, i) => {
    const list = [...c.marks].sort((a, b) => b.item.y - a.item.y);
    return list.length === daysIn(yearOf(start, i), months[i]) && list.every((m, d) => WEEKDAYS[weekday(iso(yearOf(start, i), months[i], d + 1))] === m.day);
  });
  // The weekdays prove the year.
  const start = [guess, guess + 1, guess - 1].find(fits);
  if (start === undefined) return null;

  const pitch = rowTop[29] - rowTop[30];
  const days: CalendarDay[] = columns.flatMap((c, i) => Array.from({ length: daysIn(yearOf(start, i), months[i]) }, (_, d) => {
    const bottom = d < 30 ? rowTop[d + 1] : rowTop[30] - pitch;
    const cell = body.filter((t) => t.y <= rowTop[d] + 3 && t.y > bottom + 3 && middle(t) > c.x && middle(t) < (columns[i + 1]?.x ?? Infinity) && !inDateColumn(t));
    const text = cellText(cell);
    const number = /\(\s*(\d{1,3})\s*\)\s*$/.exec(text);
    return { date: iso(yearOf(start, i), months[i], d + 1), workingDay: number ? Number(number[1]) : null, title: tidyTitle(number ? text.slice(0, number.index) : text), type: null };
  }));
  const counted = days.filter((d) => d.workingDay);
  const [first, last] = [counted[0]?.date ?? "9", counted.at(-1)?.date ?? "0"];
  for (const d of days) if (d.title) d.type = typeOf(d.title, !d.workingDay && d.date > first && d.date < last && weekday(d.date) % 6 !== 0);
  return { programmes: named?.[1].trim() ?? "", session: named ? capital(named[2].split(/\s+/)[0]) + " " + named[2].split(/\s+/)[1] : "", days };
}

export async function readCalendarPdf(data: Uint8Array): Promise<ReadCalendar | null> {
  const { getDocumentProxy } = await import("unpdf");
  // The reader takes over the bytes it is given, so it gets a copy.
  const pdf = await getDocumentProxy(data.slice());
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, 4); n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      const found = readCalendarText(items.flatMap((i) => ("str" in i ? [{ text: i.str, x: i.transform[4] as number, y: i.transform[5] as number, width: i.width, height: i.height }] : [])));
      if (found) return found;
    }
    return null;
  } finally { await pdf.destroy(); }
}

/** Things the Dean should look at before publishing. */
export function checkDays(days: CalendarDay[]): string[] {
  const notes: string[] = [];
  const counted = days.filter((d) => d.workingDay !== null);
  if (days.length && !counted.length) return ["No working days are numbered."];
  counted.forEach((d, i) => {
    const expected = i ? counted[i - 1].workingDay! + 1 : 1;
    if (d.workingDay !== expected) notes.push(`${d.date} is numbered ${d.workingDay}, but ${expected} comes next.`);
  });
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (d.workingDay === null && !d.title && weekday(d.date) % 6 !== 0 && counted.length && d.date > counted[0].date && d.date < counted.at(-1)!.date) notes.push(`${d.date} is a weekday with no working day number and no reason.`);
  }
  return notes;
}

/** Programme and semesters named on a calendar, e.g. "B.Tech. (II, IV)". No brackets means every semester. */
export function appliesTo(programmes: string, programme: string, semester: number): boolean {
  const name = { BTECH: "b\\.?\\s*tech", MTECH: "m\\.?\\s*tech", PHD: "ph\\.?\\s*d" }[programme];
  const m = name && new RegExp(`${name}\\.?\\s*(?:\\(([^)]*)\\))?`, "i").exec(programmes);
  if (!m) return false;
  const roman = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  return !m[1] || (m[1].toUpperCase().match(/\b([IVX]+|\d+)\b/g) ?? []).some((s) => s === roman[semester - 1] || Number(s) === semester);
}

/** Days next to each other with the same title become one entry with a start and an end. */
export function toEvents(days: CalendarDay[], calendarId: string) {
  const list: { id: string; title: string; type: EventType; startDate: string; endDate: string; description: string }[] = [];
  for (const d of days) {
    if (!d.title || !d.type || !isIsoDate(d.date)) continue;
    const last = list.at(-1);
    if (last && last.title === d.title && last.type === d.type && addDays(last.endDate, 1) === d.date) last.endDate = d.date;
    else list.push({ id: `${calendarId}-${d.date}`, title: d.title, type: d.type, startDate: d.date, endDate: d.date, description: "" });
  }
  return list;
}
