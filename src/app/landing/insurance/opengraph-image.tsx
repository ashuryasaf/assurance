import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "Assurance — שיחה רגועה על הביטוח שלכם";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** next/og paints Hebrew left-to-right, so reverse the string for a correct visual. */
function ogHebrew(text: string) {
  return [...text].reverse().join("");
}

async function loadAssistant() {
  try {
    return await readFile(join(process.cwd(), "src/app/landing/insurance/Assistant-Bold.ttf"));
  } catch {
    return null;
  }
}

export default async function OpengraphImage() {
  const assistant = await loadAssistant();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          alignItems: "flex-end",
          padding: "72px 88px",
          background: "#f4f0e8",
          color: "#1c2a3a",
          fontFamily: assistant ? "Assistant" : "system-ui, -apple-system, sans-serif",
          textAlign: "right",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px", fontSize: "30px", fontWeight: 700 }}>
          <span style={{ color: "#3d5c52", fontWeight: 800 }}>{ogHebrew("ביטוח ·")}</span>
          <span>Assurance</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "16px", maxWidth: "880px" }}>
          <div style={{ fontSize: "62px", fontWeight: 800, lineHeight: 1.15 }}>
            {ogHebrew("שיחה רגועה על הביטוח שלכם")}
          </div>
          <div style={{ fontSize: "30px", color: "#3e4d5c", lineHeight: 1.4 }}>
            {ogHebrew("ליווי אישי, בלי לחץ ובלי התחייבות. השאירו פרטים ונחזור אליכם.")}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            fontSize: "22px",
            color: "#3e4d5c",
          }}
        >
          <div
            style={{
              padding: "10px 20px",
              borderRadius: "999px",
              background: "#1f3d36",
              fontWeight: 700,
              color: "#f7f4ee",
            }}
          >
            {ogHebrew("להשאיר פרטים")}
          </div>
          <div style={{ display: "flex", gap: "28px" }}>
            <span>{ogHebrew("דירה")}</span>
            <span>{ogHebrew("רכב")}</span>
            <span>{ogHebrew("בריאות")}</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: assistant
        ? [{ name: "Assistant", data: assistant, weight: 700, style: "normal" }]
        : undefined,
    },
  );
}
