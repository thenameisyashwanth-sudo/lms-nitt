import "server-only";
import Papa from "papaparse";
import { utils, write } from "xlsx";
import type { Report } from "./reports";

/** Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export const safeCell = (v: string | number): string | number => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export const toCsv = (r: Report): string => Papa.unparse({ fields: r.sections[0].columns, data: r.sections[0].rows.map((row) => row.map(safeCell)) });

/** SheetJS is used for writing only. We never parse uploaded workbooks with it. */
export function toXlsx(r: Report, generatedAt: string, user: string): Buffer {
  const rows: (string | number)[][] = [["National Institute of Technology, Tiruchirappalli"], [r.title], [r.subtitle], [`Generated ${generatedAt} for ${user}`]];
  for (const s of r.sections) rows.push([], ...(s.heading ? [[s.heading]] : []), s.columns, ...s.rows.map((x) => x.map(safeCell)));
  const sheet = utils.aoa_to_sheet(rows);
  sheet["!cols"] = r.sections[0].columns.map((c, i) => ({ wch: Math.min(48, Math.max(c.length, ...r.sections[0].rows.map((x) => String(x[i] ?? "").length)) + 2) }));
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, "Report");
  return write(book, { type: "buffer", bookType: "xlsx" });
}
