import { layoutWord } from "@/lib/blockfont";

const C = 16; // px per unit in the 1000 x 345 poster
const STEPS = 7;

function lines(word: string[], cell: number) {
  return word.map((w, li) => {
    const { glyphs } = layoutWord(w);
    return glyphs.map((p, gi) => (p.g ? <path key={`${li}-${gi}`} d={p.g.d} transform={`translate(${p.x * cell} ${li * 11 * cell}) scale(${cell})`} fillRule="evenodd" /> : null));
  });
}

/**
 * The settled wordmark as plain SVG: what mobile, reduced motion and the first paint show. White faces with a vermilion
 * extrusion stepped down and to the right. `tall` is the same mark sized for a narrow screen.
 */
export function HeroPoster({ tall = false }: { tall?: boolean }) {
  const id = tall ? "wm-tall" : "wm-wide";
  const vb = tall ? "0 0 775 350" : "0 0 1000 350";
  return (
    <svg className={`poster ${tall ? "poster-tall" : "poster-wide"}`} viewBox={vb} role="img" aria-label="QuietTill" focusable="false">
      <defs>
        <g id={id}>{lines(["QUIET", "TILL"], C)}</g>
      </defs>
      <g transform="translate(4 4)">
        {Array.from({ length: STEPS }, (_, k) => (
          <use key={k} href={`#${id}`} x={(STEPS - k) * 1.7} y={(STEPS - k) * 1.7} fill="#ff4a1c" />
        ))}
        <use href={`#${id}`} fill="#fff" />
      </g>
    </svg>
  );
}
