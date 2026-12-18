import type { CSSProperties, ElementType } from "react";

type Size = "xl" | "l" | "m" | "s";
type Fx = "wipe" | "assemble" | "draw" | "none";
type Tone = "ink" | "paper" | "seal" | "cyan";

interface Props {
  text: string;
  as?: ElementType;
  size?: Size;
  fx?: Fx;
  tone?: Tone;
  /** Flat 3D: a stepped vermilion copy behind the letters. */
  extrude?: boolean;
  className?: string;
}

/**
 * A display heading in Tektur. Real text, uppercase. Each letter is its own box so the scroll effects (block wipe, block-by-block
 * assembly) can run letter by letter; the plain text is in the DOM once for screen readers, search engines and copy.
 */
export function Display({ text, as: Tag = "span", size = "l", fx = "wipe", tone = "ink", extrude = false, className = "" }: Props) {
  const words = text.split(/\s+/).filter(Boolean);
  const longest = Math.max(...words.map((w) => w.length));
  let n = 0;
  return (
    <Tag className={`dsp dsp-${size} dsp-${fx} dsp-${tone}${extrude ? " dsp-ex" : ""} ${className}`} data-fx={fx === "none" ? undefined : fx} style={{ ["--dsp-chars" as string]: longest } as CSSProperties}>
      <span className="sr">{text}</span>
      <span className="dsp-vis" aria-hidden="true">
        {words.map((w, wi) => (
          <span className="dsp-w" key={wi}>
            {[...w.toUpperCase()].map((c, ci) => (
              <span className="dsp-g" key={ci} style={{ ["--i" as string]: n++ } as CSSProperties}>
                {c}
              </span>
            ))}
          </span>
        ))}
      </span>
    </Tag>
  );
}
