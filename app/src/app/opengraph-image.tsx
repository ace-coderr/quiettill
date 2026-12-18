import { ImageResponse } from "next/og";
import { wordPaths } from "@/lib/brand-svg";

export const alt = "QuietTill: get paid and borrow without exposing your numbers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The settled hero: the extruded block wordmark and Clerk, on black. */
export default function Og() {
  const cell = 12.5;
  const paths = wordPaths(["QUIET", "TILL"], cell);
  const steps = [9, 7.5, 6, 4.5, 3, 1.5];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#000", display: "flex", flexDirection: "column", padding: 56, color: "#fff" }}>
        <div style={{ display: "flex", flex: 1, alignItems: "flex-start", justifyContent: "space-between" }}>
          <svg width="640" height="350" viewBox="0 0 640 350">
            {steps.map((o, k) => (
              <g key={k} transform={`translate(${o + 4} ${o + 4})`}>
                {paths.map((p, i) => (
                  <path key={i} d={p.d} transform={p.transform} fill="#ff4a1c" fillRule="evenodd" />
                ))}
              </g>
            ))}
            <g transform="translate(4 4)">
              {paths.map((p, i) => (
                <path key={i} d={p.d} transform={p.transform} fill="#fff" fillRule="evenodd" />
              ))}
            </g>
          </svg>
          <svg width="300" height="375" viewBox="0 0 120 150">
            <rect x="32" y="120" width="16" height="10" fill="#000" stroke="#fff" strokeWidth="1.5" />
            <rect x="72" y="120" width="16" height="10" fill="#000" stroke="#fff" strokeWidth="1.5" />
            <path d="M96 62l12 -8v62l-12 8z" fill="#000" stroke="#fff" strokeWidth="1.5" />
            <path d="M18 62h78v62H18z" fill="#fff" stroke="#000" strokeWidth="2" />
            <path d="M18 100h78v24H18z" fill="#ff4a1c" stroke="#000" strokeWidth="2" />
            <rect x="42" y="108" width="30" height="5" fill="#000" />
            <rect x="26" y="68" width="8" height="6" fill="#000" />
            <rect x="37" y="68" width="8" height="6" fill="#000" />
            <rect x="48" y="68" width="8" height="6" fill="#000" />
            <rect x="59" y="68" width="8" height="6" fill="#22d3ee" />
            <rect x="26" y="77" width="8" height="6" fill="#000" />
            <rect x="37" y="77" width="8" height="6" fill="#000" />
            <rect x="48" y="77" width="8" height="6" fill="#000" />
            <rect x="59" y="77" width="8" height="6" fill="#000" />
            <path d="M24 10h58l12 12v36H24z" fill="#000" stroke="#fff" strokeWidth="2" />
            <rect x="30" y="18" width="52" height="38" fill="#04141a" />
            <rect x="38" y="30" width="10" height="12" fill="#22d3ee" />
            <rect x="62" y="30" width="10" height="12" fill="#22d3ee" />
            <rect x="94" y="30" width="10" height="9" fill="#fff" stroke="#000" strokeWidth="1.5" />
            <rect x="49" y="0" width="10" height="4" fill="#ff4a1c" />
          </svg>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderTop: "2px solid #444", paddingTop: 22 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 44, fontWeight: 700 }}>Get paid. Borrow against it. Show no one.</div>
            <div style={{ fontSize: 24, color: "#b5b5b5" }}>Live on BNB Smart Chain testnet · Encrypted by Zama FHE</div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
