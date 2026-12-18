import { ImageResponse } from "next/og";
import { wordPaths } from "@/lib/wordmark";
import { ClerkArt, CLERK_VB } from "@/components/ClerkArt";

export const alt = "QuietTill: get paid and borrow without exposing your numbers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The settled hero: the extruded Tektur wordmark and Clerk, on black. */
export default function Og() {
  const cell = 14.5;
  const paths = wordPaths(["QUIET", "TILL"], cell);
  const steps = [9, 7.5, 6, 4.5, 3, 1.5];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#000", display: "flex", flexDirection: "column", padding: 56, color: "#fff" }}>
        <div style={{ display: "flex", flex: 1, alignItems: "flex-start", justifyContent: "space-between" }}>
          <svg width="680" height="350" viewBox="0 0 680 350">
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
          <svg width="300" height="296" viewBox={`${CLERK_VB.full.x} ${CLERK_VB.full.y} ${CLERK_VB.full.w} ${CLERK_VB.full.h}`}>
            {ClerkArt({ text: false, still: true })}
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
