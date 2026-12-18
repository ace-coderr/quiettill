import { layoutLines, letterPath } from "@/lib/wordmark";

const C = 16; // px per unit in the poster
const STEPS = 7;
/** Units of the 3D view (see HeroScene): 58 wide, 23.5 tall, the wordmark's top-left at (0.5, 1.15). */
export const VIEW = { w: 58, h: 23.5, x: 0.5, y: 1.15 };

/**
 * The settled wordmark as plain SVG, set from the real Tektur outlines: what mobile, reduced motion and the first paint show.
 * White faces with a vermilion extrusion stepped down and to the right. `tall` is the same mark cropped for a narrow screen.
 */
export function HeroPoster({ tall = false }: { tall?: boolean }) {
  const { placed, width, height } = layoutLines(["QUIET", "TILL"]);
  const id = tall ? "wm-tall" : "wm-wide";
  const ox = tall ? 0.6 : VIEW.x;
  const oy = tall ? 0.6 : VIEW.y;
  const vw = tall ? width + 2.2 : VIEW.w;
  const vh = tall ? height + 2.4 : VIEW.h;
  return (
    <svg className={`poster ${tall ? "poster-tall" : "poster-wide"}`} viewBox={`0 0 ${vw * C} ${vh * C}`} role="img" aria-label="QuietTill" focusable="false">
      <defs>
        <g id={id}>
          {placed.map((p, i) => (
            <path key={i} d={letterPath(p.letter)} transform={`translate(${((ox + p.x) * C).toFixed(1)} ${((oy + p.y) * C).toFixed(1)}) scale(${C})`} fillRule="evenodd" />
          ))}
        </g>
      </defs>
      <g>
        {Array.from({ length: STEPS }, (_, k) => (
          <use key={k} href={`#${id}`} x={(STEPS - k) * 1.7} y={(STEPS - k) * 1.7} fill="#ff4a1c" />
        ))}
        <use href={`#${id}`} fill="#fff" />
      </g>
    </svg>
  );
}
