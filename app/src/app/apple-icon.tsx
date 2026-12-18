import { ImageResponse } from "next/og";
import { markPaths } from "@/lib/brand-svg";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  const m = markPaths(180);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#000", display: "flex" }}>
        <svg width="180" height="180" viewBox="0 0 180 180">
          <path d={m.q} transform={m.transform} fill="#ff4a1c" fillRule="evenodd" />
        </svg>
      </div>
    ),
    size,
  );
}
