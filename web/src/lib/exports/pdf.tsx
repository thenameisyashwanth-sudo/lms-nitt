import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { emblem } from "./emblem";
import type { Report } from "./reports";

const s = StyleSheet.create({
  page: { paddingTop: 34, paddingBottom: 46, paddingHorizontal: 34, fontSize: 9, fontFamily: "Helvetica", color: "#17202f" },
  letterhead: { flexDirection: "row", alignItems: "center", gap: 10 },
  emblem: { width: 36, height: 36 },
  institute: { fontSize: 11, fontFamily: "Helvetica-Bold", color: "#7f2811" },
  system: { fontSize: 8.5, color: "#55617a", marginTop: 2 },
  rule: { borderBottomWidth: 1.5, borderBottomColor: "#7f2811", marginTop: 8, marginBottom: 12 },
  title: { fontSize: 15, fontFamily: "Helvetica-Bold" },
  subtitle: { marginTop: 3, marginBottom: 12, color: "#55617a" },
  heading: { fontSize: 11, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 5 },
  note: { marginBottom: 8, lineHeight: 1.4 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#d8dee9" },
  head: { backgroundColor: "#e6ebf3", fontFamily: "Helvetica-Bold", color: "#17335f" },
  cell: { paddingVertical: 4.5, paddingHorizontal: 4 },
  foot: { position: "absolute", bottom: 22, left: 34, right: 34, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: "#55617a" },
});

export function renderPdf(report: Report, generatedAt: string, user: string): Promise<Buffer> {
  return renderToBuffer(
    <Document title={report.title} author="NIT Tiruchirappalli LMS">
      <Page size="A4" orientation={report.landscape ? "landscape" : "portrait"} style={s.page}>
        <View style={s.letterhead}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text; the name is beside it */}
          <Image src={emblem()} style={s.emblem} />
          <View><Text style={s.institute}>National Institute of Technology, Tiruchirappalli</Text><Text style={s.system}>Learning Management System</Text></View>
        </View>
        <View style={s.rule} />
        <Text style={s.title}>{report.title}</Text>
        <Text style={s.subtitle}>{report.subtitle}</Text>
        {report.sections.map((sec, i) => {
          const widths = sec.widths ?? sec.columns.map(() => 1);
          return (
            <View key={i}>
              {sec.heading && <Text style={s.heading}>{sec.heading}</Text>}
              {sec.note && <Text style={s.note}>{sec.note}</Text>}
              <View style={[s.row, s.head]} fixed={sec.rows.length > 25}>{sec.columns.map((c, j) => <Text key={j} style={[s.cell, { flexGrow: widths[j], flexBasis: 0 }]}>{c}</Text>)}</View>
              {sec.rows.map((r, k) => <View key={k} style={s.row} wrap={false}>{r.map((c, j) => <Text key={j} style={[s.cell, { flexGrow: widths[j], flexBasis: 0 }]}>{String(c)}</Text>)}</View>)}
              {!sec.rows.length && <Text style={s.cell}>No entries for these filters.</Text>}
            </View>
          );
        })}
        <View style={s.foot} fixed><Text>Generated {generatedAt} for {user}</Text><Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} /></View>
      </Page>
    </Document>,
  );
}
