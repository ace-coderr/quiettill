import { useId } from "react";

export type ClerkMood = "idle" | "scan" | "fly" | "happy" | "sad" | "work";

const LINES = ["9F3A 07C1 D2B8", "E41C 5A90 3B7F", "0D6E A2F4 81C3", "7B28 C9E5 14DA", "9F3A 07C1 D2B8", "E41C 5A90 3B7F", "0D6E A2F4 81C3", "7B28 C9E5 14DA"];

/**
 * Clerk: the QuietTill mascot. A boxy cash-register robot with a small screen for a face that scrolls ciphertext and a
 * scanner on its side. Flat 3D look (white front, black side, vermilion drawer, cyan light). Decorative, so hidden from
 * assistive technology; put the meaning in the text next to it.
 */
export function Clerk({ size = 120, fluid = false, mood = "idle", beam = false, className = "" }: { size?: number; fluid?: boolean; mood?: ClerkMood; beam?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
  const happy = mood === "happy";
  const sad = mood === "sad";
  return (
    <svg className={`clerk ${className}`} {...(fluid ? { style: { width: "100%", height: "auto" } } : { width: size, height: size * 1.25 })} viewBox="0 0 120 150" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={`scr-${id}`}>
          <rect x="30" y="18" width="52" height="38" />
        </clipPath>
      </defs>
      <g className={mood === "fly" || mood === "scan" ? "bob" : undefined}>
        {/* thrusters */}
        {mood === "fly" && (
          <g>
            <path className="flame" d="M38 128l6 0-3 22z" fill="#ff4a1c" />
            <path className="flame" d="M76 128l6 0-3 22z" fill="#ff4a1c" />
            <path className="flame" d="M40 128l2 0-1 12z" fill="#22d3ee" />
            <path className="flame" d="M78 128l2 0-1 12z" fill="#22d3ee" />
          </g>
        )}
        {/* legs */}
        <rect x="32" y="120" width="16" height="10" fill="#000" stroke="#fff" strokeWidth="1.5" />
        <rect x="72" y="120" width="16" height="10" fill="#000" stroke="#fff" strokeWidth="1.5" />
        {/* body: black side face, white front face, vermilion drawer */}
        <path d="M96 62l12 -8v62l-12 8z" fill="#000" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M18 62h78v62H18z" fill="#fff" stroke="#000" strokeWidth="2" />
        <path d="M18 100h78v24H18z" fill="#ff4a1c" stroke="#000" strokeWidth="2" />
        <rect x="42" y="108" width="30" height="5" fill="#000" />
        {/* keys */}
        {[0, 1, 2].map((r) =>
          [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={26 + c * 11} y={68 + r * 9} width="8" height="6" fill={r === 0 && c === 3 ? "#22d3ee" : "#000"} />)
        )}
        {/* head */}
        <path d="M24 10h58l12 12v36H24z" fill="#000" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        <path d="M94 22l12 -8v36l-12 8z" fill="#000" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
        <g clipPath={`url(#scr-${id})`}>
          <rect x="30" y="18" width="52" height="38" fill="#04141a" />
          <g className="scroll" fill="#22d3ee" fontSize="7.5" fontFamily="monospace" opacity="0.55">
            {LINES.map((l, i) => (
              <text key={i} x="33" y={26 + i * 12}>
                {l}
              </text>
            ))}
          </g>
        </g>
        {/* eyes */}
        <g className="blink">
          {happy ? (
            <>
              <path d="M38 38l5 -6 5 6" stroke="#22d3ee" strokeWidth="3" fill="none" />
              <path d="M62 38l5 -6 5 6" stroke="#22d3ee" strokeWidth="3" fill="none" />
            </>
          ) : sad ? (
            <>
              <rect x="38" y="32" width="10" height="4" fill="#ff4a1c" />
              <rect x="62" y="32" width="10" height="4" fill="#ff4a1c" />
              <rect x="44" y="46" width="22" height="3" fill="#ff4a1c" />
            </>
          ) : (
            <>
              <rect x="38" y="30" width="10" height="12" fill="#22d3ee" />
              <rect x="62" y="30" width="10" height="12" fill="#22d3ee" />
            </>
          )}
        </g>
        {/* scanner emitter */}
        <rect x="94" y="30" width="10" height="9" fill="#fff" stroke="#000" strokeWidth="1.5" />
        <rect x="102" y="32" width="4" height="5" fill="#22d3ee" />
        {beam && <path className="beam" d="M108 34.5H200" stroke="#22d3ee" strokeWidth="3" strokeDasharray="10 8" />}
        {/* antenna */}
        <rect x="52" y="2" width="4" height="9" fill="#000" />
        <rect x="49" y="0" width="10" height="4" fill="#ff4a1c" />
      </g>
    </svg>
  );
}
