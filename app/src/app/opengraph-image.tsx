import { ImageResponse } from "next/og";

export const alt = "QuietTill: get paid and borrow without exposing your numbers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Og() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#e6e1d3", display: "flex", alignItems: "center", padding: 80, gap: 70, fontFamily: "Georgia, serif" }}>
        <div style={{ width: 340, height: 440, background: "#fdfbf5", display: "flex", flexDirection: "column", padding: 34, gap: 22, boxShadow: "0 12px 30px rgba(21,24,34,.25)" }}>
          <div style={{ height: 16, background: "#151822", width: "70%" }} />
          <div style={{ height: 16, background: "#151822", width: "45%" }} />
          <div style={{ height: 16, background: "#151822", width: "70%" }} />
          <div style={{ marginTop: 20, height: 56, background: "#151822", borderLeft: "10px solid #c73a1f", width: "100%" }} />
          <div style={{ height: 56, background: "#151822", borderLeft: "10px solid #c73a1f", width: "100%" }} />
          <div style={{ height: 24, background: "#c73a1f", width: "100%", marginTop: "auto" }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20, color: "#151822", width: 630 }}>
          <div style={{ fontSize: 30, color: "#c73a1f", letterSpacing: 4 }}>QUIETTILL</div>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 66, lineHeight: 1.08, fontWeight: 700 }}>
            <div>Get paid.</div>
            <div>Borrow against it.</div>
            <div>Show no one.</div>
          </div>
          <div style={{ fontSize: 28, color: "#394050", lineHeight: 1.3 }}>Private payments, books and credit on BNB Smart Chain.</div>
        </div>
      </div>
    ),
    size,
  );
}
