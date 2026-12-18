import { GLYPH_H, layoutWord } from "@/lib/blockfont";

/** A line of text as one SVG in the Blockprint face. Used for the wordmark in the nav, the footer and the closing line. */
export function Wordmark({ text = "QUIETTILL", height = 22, label = "QuietTill", className = "" }: { text?: string; height?: number; label?: string; className?: string }) {
  const { glyphs, width } = layoutWord(text.toUpperCase());
  const w = width + 0.5;
  return (
    <svg className={className} role="img" aria-label={label} viewBox={`0 0 ${w} ${GLYPH_H + 0.5}`} height={height} width={(height * w) / (GLYPH_H + 0.5)} fill="currentColor" focusable="false">
      {glyphs.map((p, i) => (p.g ? <path key={i} d={p.g.d} transform={`translate(${p.x + 0.5} 0.5)`} fillRule="evenodd" /> : null))}
    </svg>
  );
}
