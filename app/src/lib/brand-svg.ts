import { glyph, layoutWord } from "./blockfont";

/** Path data for the brand graphics (favicon, touch icon, social image). Same outlines as the on-page block font. */
export function markPaths(box = 32) {
  const q = glyph("Q")!;
  const s = (box / 32) * 2.35;
  const tx = (box - q.w * s) / 2;
  const ty = (box - 10 * s) / 2;
  return { q: q.d, transform: `translate(${tx} ${ty}) scale(${s})`, plate: `M0 0h${box * 0.78125}l${box * 0.21875} ${box * 0.21875}v${box * 0.78125}H0z` };
}

export function wordPaths(words: string[], cell: number) {
  return words.flatMap((w, li) => layoutWord(w).glyphs.filter((p) => p.g).map((p) => ({ d: p.g!.d, transform: `translate(${p.x * cell} ${li * 11 * cell}) scale(${cell})` })));
}
