import "server-only";
import { getDocumentProxy } from "unpdf";
import { readCalendarText, type ReadCalendar } from "@/lib/calendar-pdf";

export async function readCalendarPdf(data: Uint8Array): Promise<ReadCalendar | null> {
  // The reader takes over the bytes it is given, so it gets a copy.
  const pdf = await getDocumentProxy(data.slice());
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, 4); n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      const found = readCalendarText(items.flatMap((i) => ("str" in i ? [{ text: i.str, x: i.transform[4] as number, y: i.transform[5] as number, width: i.width, height: i.height }] : [])));
      if (found) return found;
    }
    return null;
  } finally { await pdf.loadingTask.destroy(); }
}
