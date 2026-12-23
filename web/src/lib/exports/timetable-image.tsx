import "server-only";
import { ImageResponse } from "next/og";
import { DAY_NAMES } from "@/lib/dates";
import type { Timetable } from "@/lib/integrations/timetable/types";
import { emblem } from "./emblem";

export function timetableImage(t: Timetable, subtitle: string, generatedAt: string, headers: HeadersInit) {
  const cell = { display: "flex", flexDirection: "column", flex: 1, padding: "8px 9px", borderRight: "1px solid #e0dedd", minWidth: 0 } as const;
  return new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#fff", color: "#1c1a19", padding: 36, fontSize: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 22, color: "#7f2811" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- this is drawn into a picture, not a page */}
        <img src={`data:image/png;base64,${emblem().toString("base64")}`} alt="" width={52} height={52} />
        National Institute of Technology, Tiruchirappalli
      </div>
      <div style={{ display: "flex", fontSize: 32, marginTop: 10 }}>{t.title}</div>
      <div style={{ display: "flex", color: "#5f5a57", marginTop: 4 }}>{subtitle}</div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 22, border: "1px solid #e0dedd", flex: 1 }}>
        <div style={{ display: "flex", background: "#7f2811", color: "#fff" }}><div style={cell}>Day</div>{t.slots.map((s) => <div key={s.index} style={cell}>{`${s.start} to ${s.end}`}</div>)}</div>
        {[1, 2, 3, 4, 5].map((d) => (
          <div key={d} style={{ display: "flex", flex: 1, borderTop: "1px solid #e0dedd" }}>
            <div style={{ ...cell, justifyContent: "center" }}>{DAY_NAMES[d]}</div>
            {t.slots.map((s) => { const e = t.entries.find((x) => x.day === d && x.slot === s.index); return <div key={s.index} style={{ ...cell, justifyContent: "center", background: e ? "#f7ebe7" : "#fff" }}><div style={{ display: "flex", fontSize: 20 }}>{e?.code ?? ""}</div><div style={{ display: "flex", fontSize: 15, color: "#5f5a57" }}>{e?.room ?? ""}</div></div>; })}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", marginTop: 14, fontSize: 15, color: "#5f5a57" }}>{`Generated ${generatedAt}`}</div>
    </div>,
    { width: 1500, height: 890, headers },
  );
}
