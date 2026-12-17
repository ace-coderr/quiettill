import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#c73a1f", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="120" height="120" viewBox="0 0 32 32">
          <path d="M6 2h20v26l-2.5-2-2.5 2-2.5-2-2.5 2-2.5-2-2.5 2-2.5-2L6 28z" fill="#fdfbf5" />
          <rect x="10" y="8" width="12" height="2.6" fill="#151822" />
          <rect x="10" y="13" width="8" height="2.6" fill="#151822" />
          <rect x="10" y="18" width="12" height="3.4" fill="#c73a1f" />
        </svg>
      </div>
    ),
    size,
  );
}
