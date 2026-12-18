import type { ReactElement } from "react";

/**
 * The art of Clerk, the QuietTill till-robot ("Blocky"): wide slabs, a screen head with a ciphertext ticker on the forehead,
 * a till keypad, a vermilion drawer, a receipt slot, a scanner arm and boot thrusters. Flat 3D: every part is a box with a
 * front face and a darker side face running down and to the right.
 *
 * This file is plain markup with class names and no state, so the same art serves the page (Clerk.tsx adds the motion in CSS)
 * and the social image. Poses are chosen by `data-mood` on the root svg; see the Clerk block in globals.css.
 */
export const CK = { ink: "#000", front: "#f4f4f4", side: "#9c9c9c", dark: "#161616", dark2: "#2c2c2c", seal: "#ff4a1c", sealSide: "#a82a0a", cyan: "#22d3ee", glass: "#031418" };
const SW = 3;
const r1 = (n: number) => Math.round(n * 10) / 10;
type Pt = [number, number];

function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: Pt[] = [];
  for (const q of p.reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const poly = (pts: Pt[]) => pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(" ");

interface BoxOpt {
  f?: string;
  s?: string;
  cut?: number;
}
/** A flat 3D box: front face, and a side face offset by d down and to the right. One optional chamfer at the top left. */
function box(x: number, y: number, w: number, h: number, d: number, { f = CK.front, s = CK.side, cut = 0 }: BoxOpt = {}): ReactElement {
  const fp: Pt[] = cut
    ? [[x + cut, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y + cut]]
    : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return (
    <g>
      {d > 0 && <polygon points={poly(hull([...fp, ...fp.map(([a, b]): Pt => [a + d, b + d])]))} fill={s} stroke={CK.ink} strokeWidth={SW} strokeLinejoin="miter" />}
      <polygon points={poly(fp)} fill={f} stroke={CK.ink} strokeWidth={SW} strokeLinejoin="miter" />
    </g>
  );
}
const rect = (x: number, y: number, w: number, h: number, fill: string, extra: Record<string, string | number> = {}) => <rect x={r1(x)} y={r1(y)} width={r1(w)} height={r1(h)} fill={fill} {...extra} />;
const dark = { f: CK.dark2, s: "#0a0a0a" };

const FLAME_LEN = 22;
function flame(x: number, w: number, y: number) {
  const cx = x + w / 2;
  return (
    <g className="ck-flame">
      <polygon points={poly([[x + 3, y], [x + w - 3, y], [cx, y + FLAME_LEN]])} fill={CK.seal} stroke={CK.ink} strokeWidth={2} />
      <polygon points={poly([[x + w * 0.3, y], [x + w * 0.7, y], [cx, y + FLAME_LEN * 0.55]])} fill="#ffe08a" />
      <rect x={cx - 2} y={y + FLAME_LEN + 4} width={4} height={4} fill={CK.cyan} />
    </g>
  );
}

/** Eye shapes, in head screen coordinates. */
function openEye(x: number) {
  return (
    <g key={x}>
      <rect x={x} y={66} width={34} height={44} rx={7} fill={CK.cyan} />
      <rect x={x + 5.4} y={70.6} width={8.8} height={8.8} fill="#fff" opacity={0.9} />
    </g>
  );
}

export interface ClerkArtProps {
  /** Draw the ticker text. The social image is rendered without fonts, so it passes false and gets plain bars. */
  text?: boolean;
  /** Leave out every part that only shows in another pose (aiming arm, receipt, other eyes, confetti, dust): for a still image with no CSS. */
  still?: boolean;
}

export function ClerkArt({ text = true, still = false }: ClerkArtProps = {}): ReactElement {
  const TICK = "9F3A 07C1 D2B8 E41C 5A90 3B7F ";
  const TW = 186; // width of one copy of the ticker text
  return (
    <g className="ck-bob">
      {/* boot thrusters */}
      <g className="ck-shake">
        <g className="ck-legs">
          {[46, 142].map((x) => (
            <g key={x}>
              {flame(x + 6, 46, 268)}
              {box(x, 248, 58, 20, 7, dark)}
              {rect(x + 5, 263, 48, 3, CK.cyan, { opacity: 0.8 })}
            </g>
          ))}
        </g>

        {/* left arm: hangs holding the scanner, or swings out and aims */}
        <g className="ck-armdn">
          {box(2, 156, 24, 66, 10)}
          {box(-4, 216, 34, 16, 5, dark)}
          {rect(30, 219.5, 6, 9, CK.cyan, { stroke: CK.ink, strokeWidth: 2 })}
        </g>
        {!still && (
        <g className="ck-aim">
          <g className="ck-aimarm">
            {box(-38, 154, 52, 24, 6)}
            {box(-62, 145, 24, 42, 5, dark)}
            {rect(-68, 154.5, 6, 23, CK.cyan, { stroke: CK.ink, strokeWidth: 2 })}
          </g>
          <rect className="ck-beam" x={-70} y={164} width={1} height={5} fill={CK.cyan} />
          <rect className="ck-beam ck-beamglow" x={-70} y={161.5} width={1} height={10} fill={CK.cyan} />
        </g>
        )}

        {/* body */}
        {box(32, 146, 186, 94, 18)}
        <g>
          {rect(44, 156, 76, 50, CK.dark, { stroke: CK.ink, strokeWidth: SW })}
          {Array.from({ length: 3 }, (_, r) =>
            Array.from({ length: 4 }, (_, c) => {
              const kw = (76 - 3 * 5) / 4;
              const kh = (50 - 3 * 4) / 3;
              const hot = r === 2 && c === 3;
              return <rect key={`${r}${c}`} className={hot ? "ck-hotkey" : undefined} x={r1(44 + 3 + c * (kw + 3))} y={r1(156 + 3 + r * (kh + 3))} width={r1(kw)} height={r1(kh)} fill={hot ? CK.cyan : "#8d8d8d"} />;
            }),
          )}
        </g>
        {rect(134, 164, 50, 8, CK.ink)}
        {/* drawer */}
        {box(42, 212, 166, 22, 8, { f: CK.seal, s: CK.sealSide })}
        {rect(42 + 166 * 0.3, 212 + 22 * 0.38, 166 * 0.4, 4, CK.ink)}

        {/* receipt: prints out of the slot in the success pose; a nested svg is the window it prints through */}
        {!still && (
        <svg className="ck-win" x={142} y={172} width={34} height={64} overflow="hidden">
          <g className="ck-paper">
            <path d="M0 0H34V58l-5.7 5l-5.7-5l-5.7 5l-5.7-5l-5.7 5l-5.7-5Z" fill="#fff" stroke={CK.ink} strokeWidth={2.6} strokeLinejoin="miter" />
            {rect(5, 8, 24, 3, "#9a9a9a")}
            {rect(5, 16, 14, 3, "#9a9a9a")}
            {rect(5, 24, 24, 3, "#9a9a9a")}
            {rect(5, 32, 14, 3, "#9a9a9a")}
            {rect(5, 40, 24, 5, CK.seal)}
            <path d="M6 51l4 4l9-9" fill="none" stroke={CK.ink} strokeWidth={3} />
          </g>
        </svg>
        )}

        {/* ears */}
        {box(28, 66, 20, 34, 5, dark)}
        {box(224, 66, 20, 34, 5, dark)}

        {/* antenna */}
        <g className="ck-ant">
          {rect(137, 12, 6, 18, CK.front, { stroke: CK.ink, strokeWidth: 2.5 })}
          <rect className="ck-antlight" x={132} y={2} width={16} height={12} fill={CK.seal} stroke={CK.ink} strokeWidth={2.5} />
        </g>

        {/* head */}
        {box(52, 28, 150, 108, 18, { cut: 32 })}
        {/* forehead ticker */}
        {rect(62, 36, 130, 16, CK.glass, { stroke: CK.cyan, strokeOpacity: 0.5, strokeWidth: 1.6 })}
        <svg x={64} y={37} width={126} height={14} overflow="hidden">
          {text ? (
            <g className="ck-scroll">
              <text className="ck-tt" x={0} y={11} fontSize={11} fill={CK.cyan} fillOpacity={0.75} textLength={TW} lengthAdjust="spacing" xmlSpace="preserve">
                {TICK}
              </text>
              <text className="ck-tt" x={TW} y={11} fontSize={11} fill={CK.cyan} fillOpacity={0.75} textLength={TW} lengthAdjust="spacing" xmlSpace="preserve">
                {TICK}
              </text>
            </g>
          ) : (
            <g>{[0, 1, 2, 3, 4, 5, 6].map((i) => rect(2 + i * 18, 4, 12, 5, CK.cyan, { opacity: 0.55 }))}</g>
          )}
        </svg>
        {/* screen */}
        {rect(62, 58, 130, 68, CK.glass, { className: "ck-screen", stroke: CK.cyan, strokeWidth: 3 })}
        <g className="ck-face">
          <g className="ck-look">
            <g className="ck-e-open">
              <g className="ck-blink">{[82, 140].map(openEye)}</g>
            </g>
          </g>
          {/* happy */}
          {!still && (<>
          <g className="ck-e-arc" fill="none" stroke={CK.cyan} strokeWidth={10.5} strokeLinecap="square" strokeLinejoin="miter">
            <path d="M82 104L99 74L116 104" />
            <path d="M140 104L157 74L174 104" />
          </g>
          {/* error */}
          <g className="ck-e-err" fill={CK.seal}>
            <rect x={120} y={64} width={14} height={34} />
            <rect x={120} y={104} width={14} height={14} />
          </g>
          {/* loading: the eyes sweep left and right */}
          <g className="ck-e-load">
            <g className="ck-sweep">
              <g opacity={0.2}>{[56, 114].map(openEye)}</g>
              <g opacity={0.2}>{[108, 166].map(openEye)}</g>
              {[82, 140].map(openEye)}
            </g>
            <path d="M86 118l-10 0m6 -4l-6 4l6 4M168 118l10 0m-6 -4l6 4l-6 4" fill="none" stroke={CK.cyan} strokeWidth={2.6} />
          </g>
          </>)}
        </g>

        {/* right arm: plain, goes up to cheer */}
        <g className="ck-armr">
          {box(240, 156, 24, 66, 10)}
          {box(238, 216, 28, 12, 4, dark)}
        </g>

        {/* confetti for success */}
        {!still && (
        <g className="ck-conf">
          {(
            [
              [20, 34, CK.seal],
              [226, 24, CK.cyan],
              [250, 96, CK.seal],
              [8, 100, CK.cyan],
              [172, 6, CK.seal],
              [80, 4, CK.cyan],
            ] as [number, number, string][]
          ).map(([x, y, f], i) => (
            <rect key={i} className={`ck-c ck-c${i}`} x={x} y={y} width={9} height={6} fill={f} />
          ))}
        </g>
        )}
      </g>
      {/* landing dust */}
      {!still && (
      <g className="ck-dust">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} className={`ck-d ck-d${i}`} x={[38, 52, 92, 150, 194, 206][i]} y={272} width={7} height={7} fill={i % 2 ? CK.cyan : CK.seal} />
        ))}
      </g>
      )}
    </g>
  );
}

/** Viewbox of the whole robot and of the head alone. */
export const CLERK_VB = { full: { x: -4, y: 0, w: 282, h: 278 }, head: { x: 24, y: 0, w: 232, h: 152 } };
