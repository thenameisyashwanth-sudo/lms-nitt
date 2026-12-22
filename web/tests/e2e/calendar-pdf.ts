import { readFileSync } from "node:fs";

/** A small PDF with the text of a real calendar at its real position, so no institute file is kept in this project. */
export function calendarPdf(name: "july-2026" | "january-2027"): Buffer {
  const items = JSON.parse(readFileSync(`tests/fixtures/calendars/${name}.json`, "utf8")) as [string, number, number, number, number][];
  const safe = (t: string) => t.replace(/[\\()]/g, "\\$&").replace(/’/g, "\\222").replace(/–/g, "\\226");
  const text = items.map(([t, x, y, , h]) => `BT /F1 ${h} Tf ${x} ${y} Td (${safe(t)}) Tj ET`).join("\n");
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 596 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
