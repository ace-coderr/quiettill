/**
 * The QuietTill wordmark set from the real Tektur 900 outlines (see scripts/gen-wordmark.mjs). One unit is a tenth of the cap
 * height. Feeds the extruded hero, the settled poster, the favicon and the social image.
 */
import { WM, type WmLetter } from "./wordmark-data";

export const CAP = 10;
export const LINE_PITCH = 11.2; // baseline to baseline
export const TRACK = -0.1; // units between letters (about -0.01em)

export interface Placed {
  ch: string;
  x: number;
  y: number;
  letter: WmLetter;
}

/** Letters of each line, left-aligned on x = 0, line n starting n * LINE_PITCH down. */
export function layoutLines(lines: string[]) {
  let width = 0;
  const placed: Placed[] = [];
  lines.forEach((text, li) => {
    let pen = -WM[text[0]!]!.lsb; // the ink of the first letter starts at x = 0 on every line
    for (const ch of text) {
      const letter = WM[ch]!;
      placed.push({ ch, x: pen + letter.lsb, y: li * LINE_PITCH, letter });
      width = Math.max(width, pen + letter.lsb + letter.w);
      pen += letter.adv + TRACK;
    }
  });
  return { placed, width, height: CAP + (lines.length - 1) * LINE_PITCH };
}

export const letterPath = (l: WmLetter) =>
  l.shapes
    .flatMap((s) => [s.outer, ...s.holes])
    .map((loop) => "M" + loop.map((p) => `${p[0]} ${p[1]}`).join("L") + "Z")
    .join("");

/** The Q of the mark and the favicon: the Tektur Q centred in a square box, with the chamfered plate behind it. */
export function markPaths(box = 32) {
  const q = WM.Q!;
  const pts = q.shapes.flatMap((s) => s.outer);
  const y0 = Math.min(...pts.map((p) => p[1]));
  const y1 = Math.max(...pts.map((p) => p[1]));
  const s = (box * 0.58) / (y1 - y0);
  const tx = (box - q.w * s) / 2;
  const ty = (box - (y1 - y0) * s) / 2 - y0 * s;
  return { q: letterPath(q), transform: `translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${s.toFixed(4)})`, plate: `M0 0h${box * 0.78125}l${box * 0.21875} ${box * 0.21875}v${box * 0.78125}H0z` };
}

/** Path data for each letter of the given lines at one pixel size per unit, for the social image and other static art. */
export function wordPaths(lines: string[], cell: number) {
  return layoutLines(lines).placed.map((p) => ({ d: letterPath(p.letter), transform: `translate(${(p.x * cell).toFixed(2)} ${(p.y * cell).toFixed(2)}) scale(${cell})` }));
}
