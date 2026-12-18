import type { CSSProperties, ElementType } from "react";
import { GLYPH_H, layoutWord, longestWord, wordsOf } from "@/lib/blockfont";

type Size = "xl" | "l" | "m" | "s";
type Fx = "wipe" | "assemble" | "draw" | "none";
type Tone = "ink" | "paper" | "seal" | "cyan";

interface Props {
  text: string;
  as?: ElementType;
  size?: Size;
  fx?: Fx;
  tone?: Tone;
  /** Flat 3D: a vermilion copy behind each glyph, offset like an extrusion. */
  extrude?: boolean;
  className?: string;
}

/**
 * Text set in the Blockprint display face. The visible letters are inline SVG and hidden from assistive technology;
 * the real text is in the DOM for screen readers, search engines and copy. Each word fits the width of the screen.
 */
export function BlockText({ text, as: Tag = "span", size = "l", fx = "wipe", tone = "ink", extrude = false, className = "" }: Props) {
  const words = wordsOf(text);
  let n = 0;
  return (
    <Tag
      className={`bt bt-${size} bt-${fx} bt-${tone}${extrude ? " bt-ex" : ""} ${className}`}
      data-fx={fx === "none" ? undefined : fx}
      style={{ ["--bt-cells" as string]: longestWord(text) } as CSSProperties}
    >
      <span className="sr">{text}</span>
      <span className="bt-vis" aria-hidden="true">
        {words.map((w, wi) => (
          <span className="bt-w" key={wi}>
            {layoutWord(w).glyphs.map((p, gi) => {
              if (!p.g) return <span key={gi} className="bt-sp" style={{ ["--w" as string]: p.w } as CSSProperties} />;
              const i = n++;
              return (
                <span className="bt-g" key={gi} style={{ ["--i" as string]: i, ["--w" as string]: p.g.w + 0.5 } as CSSProperties}>
                  <svg viewBox={`0 0 ${p.g.w + 0.5} ${GLYPH_H + 0.5}`} focusable="false">
                    <path className="x" d={p.g.d} transform="translate(0.5 0.5)" fillRule="evenodd" />
                    <path className="f" d={p.g.d} fillRule="evenodd" />
                  </svg>
                </span>
              );
            })}
          </span>
        ))}
      </span>
    </Tag>
  );
}
