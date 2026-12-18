// Generates app/src/lib/blockfont-data.ts: the Blockprint display face.
//   npx tsx scripts/gen-blockfont.mts
// Cap height is 10 units. Heavy strokes, narrow slit counters, one large 45-degree cut per glyph, square elsewhere.
// Cut rule: top-left by default; bottom-right for glyphs whose top-left is open or already a diagonal. O and 0 get both.
import pc from "polygon-clipping";
import { writeFileSync } from "node:fs";

type Pt = [number, number];
type Geom = pc.MultiPolygon;
const P = (ring: Pt[]): Geom => [[ring]];
const R = (x: number, y: number, w: number, h: number): Geom => P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const U = (...g: Geom[]): Geom => (g.length ? pc.union(g[0]!, ...g.slice(1)) : []);
const D = (a: Geom, ...b: Geom[]): Geom => (b.length ? pc.difference(a, ...b) : a);

const S = 3.6; // vertical stroke
const B = 2.8; // horizontal bar
const H = 10;
const CUT = 3.6;

type Corner = "tl" | "tr" | "bl" | "br";
function corner(c: Corner, w: number, size: number): Geom {
  const e = 2;
  if (c === "tl") return P([[-e, -e], [size + e, -e], [-e, size + e]]);
  if (c === "tr") return P([[w + e, -e], [w - size - e, -e], [w + e, size + e]]);
  if (c === "bl") return P([[-e, H + e], [size + e, H + e], [-e, H - size - e]]);
  return P([[w + e, H + e], [w - size - e, H + e], [w + e, H - size - e]]);
}

interface Spec {
  w: number;
  add: Geom[];
  cut?: Geom[];
  post?: Geom[]; // added after the slots are cut
  c?: (Corner | [Corner, number])[];
}
const box = (w: number) => R(0, 0, w, H);
const clipBox = (w: number) => R(0, -4, w, H + 8);

function build(s: Spec): Geom {
  let g = U(...s.add);
  if (s.cut?.length) g = D(g, ...s.cut);
  if (s.post?.length) g = U(g, ...s.post);
  g = pc.intersection(g, clipBox(s.w));
  for (const c of s.c ?? []) {
    const [k, size] = Array.isArray(c) ? c : [c, CUT];
    g = D(g, corner(k, s.w, size));
  }
  return g;
}

const G: Record<string, Spec> = {
  A: { w: 10.5, add: [box(10.5)], cut: [R(S, B, 10.5 - 2 * S, 2.4), R(S, 7.6, 10.5 - 2 * S, 3)], c: [["tl", 4]] },
  B: { w: 9.5, add: [box(9.5)], cut: [R(S, 2.9, 9.5 - 2 * S, 0.8), R(S, 6.3, 9.5 - 2 * S, 0.8), R(9.5 - 1.2, 4.7, 1.3, 0.6)], c: ["tl"] },
  C: { w: 9.5, add: [box(9.5)], cut: [R(S, B, 9.5 - S + 1, H - 2 * B)], c: ["tl"] },
  D: { w: 9.5, add: [box(9.5)], cut: [R(S, 2.9, 9.5 - 2 * S, 4.2)], c: [["br", 4.6]] },
  E: { w: 9, add: [box(9)], cut: [R(S, B, 9, 0.8), R(S, 6.4, 9, 0.8)], c: ["tl"] },
  F: { w: 8.8, add: [box(8.8)], cut: [R(S, B, 9, 0.8), R(S, 6.4, 9, 4)], c: ["tl"] },
  G: { w: 9.5, add: [box(9.5)], cut: [R(S, B, 9.5, H - 2 * B)], post: [R(5.6, 4.8, 4, 2.4)], c: ["tl"] },
  H: { w: 9.5, add: [box(9.5)], cut: [R(S, -1, 9.5 - 2 * S, 4.6), R(S, 6.4, 9.5 - 2 * S, 5)], c: ["tl"] },
  I: { w: 6, add: [box(6)], cut: [R(-1, B, 2.2, H - 2 * B), R(6 - 1.2, B, 2.2, H - 2 * B)], c: [["tl", 3]] },
  J: { w: 8.5, add: [R(8.5 - S, 0, S, H), R(0, 7.2, 8.5, B), R(0, 5.2, 2.6, 4.8)], c: [["br", 3.4]] },
  K: { w: 10.5, add: [R(0, 0, S, H), P([[10.5 - 4.4, 0], [10.5 + 2, 0], [S + 4.4, 5.5], [S - 0.2, 5.5]]), P([[S - 0.2, 4.5], [S + 4.4, 4.5], [10.5 + 2, H], [10.5 - 4.4, H]])], c: ["tl"] },
  L: { w: 8.5, add: [box(8.5)], cut: [R(S, -1, 8.5, H - B + 1)], c: ["tl"] },
  M: { w: 13, add: [R(0, 0, S, H), R(13 - S, 0, S, H), P([[0, 0], [4.4, 0], [6.5 + 2.2, 7.6], [6.5 - 2.2, 7.6]]), P([[13, 0], [13 - 4.4, 0], [6.5 - 2.2, 7.6], [6.5 + 2.2, 7.6]])], c: ["tl"] },
  N: { w: 11.5, add: [R(0, 0, S, H), R(11.5 - S, 0, S, H), P([[0, 0], [4.6, 0], [11.5, H], [11.5 - 4.6, H]])], c: ["tl"] },
  O: { w: 10, add: [box(10)], cut: [R(S + 0.2, 2.9, 10 - 2 * S - 0.4, 4.2)], c: ["tl", "br"] },
  P: { w: 9.5, add: [box(9.5)], cut: [R(S, 2.9, 9.5 - 2 * S, 0.8), R(S, 6.4, 9.5, 5)], c: ["tl"] },
  Q: { w: 10, add: [box(10)], cut: [R(S + 0.2, 2.9, 10 - 2 * S - 0.4, 4.2), P([[10 - 6.0, H + 1], [10 - 4.9, H + 1], [10 - 1.4, 6.6], [10 - 2.5, 6.6]])], c: ["tl"] },
  R: { w: 9.5, add: [box(9.5)], cut: [R(S, 2.9, 9.5 - 2 * S, 0.8), R(S, 6.4, 9.5, 5)], post: [P([[4.2, 6.0], [8.2, 6.0], [9.5 + 1.5, H], [9.5 - 3.0, H]])], c: ["tl"] },
  S: { w: 9.5, add: [box(9.5)], cut: [R(S, B, 9.5, 0.9), R(-1, 6.3, 9.5 - S + 1, 0.9)], c: [["br", 4]] },
  T: { w: 10, add: [R(0, 0, 10, B), R(5 - 1.8, 0, 3.6, H)], c: ["tl"] },
  U: { w: 9.5, add: [box(9.5)], cut: [R(S, -1, 9.5 - 2 * S, 8.2)], c: ["tl"] },
  V: { w: 11, add: [P([[0, 0], [4.4, 0], [5.5 + 2.2, H], [5.5 - 2.2, H]]), P([[11, 0], [11 - 4.4, 0], [5.5 - 2.2, H], [5.5 + 2.2, H]])], c: ["br"] },
  W: { w: 15, add: [P([[0, 0], [4.2, 0], [4.9 + 2.1, H], [4.9 - 2.1, H]]), P([[7.5 - 2.1 + 0.0, H], [7.5 + 2.1, H], [7.5 + 2.1 + 0, 0]]), P([[3.8, H], [8.6, H], [7.5 + 2.1, 0], [7.5 - 2.1, 0]]), P([[15, 0], [15 - 4.2, 0], [15 - 4.9 - 2.1, H], [15 - 4.9 + 2.1, H]])], c: ["br"] },
  X: { w: 11, add: [P([[0, 0], [4.4, 0], [11, H], [11 - 4.4, H]]), P([[11, 0], [11 - 4.4, 0], [0, H], [4.4, H]])], c: ["br"] },
  Y: { w: 11, add: [P([[0, 0], [4.4, 0], [5.5 + 2.2, 5.8], [5.5 - 2.2, 5.8]]), P([[11, 0], [11 - 4.4, 0], [5.5 - 2.2, 5.8], [5.5 + 2.2, 5.8]]), R(5.5 - 1.8, 4.5, 3.6, 5.5)], c: ["br"] },
  Z: { w: 9.6, add: [R(0, 0, 9.6, B), R(0, 7.2, 9.6, B), P([[4.4, B - 0.01], [8.6, B - 0.01], [4.2, 7.21], [0, 7.21]])], c: ["tl"] },
  "0": { w: 10, add: [box(10)], cut: [P([[S + 0.2, 7.1], [S + 0.2, 5.1], [10 - S - 0.2, 2.9], [10 - S - 0.2, 4.9]])], c: ["tl", "br"] },
  "1": { w: 7, add: [R(3.2, 0, 3.8, H), R(0, 7.2, 7, B), P([[0, 3.6], [3.2, 0], [3.2, 3.6]])], c: [] },
  "2": { w: 9, add: [box(9)], cut: [R(-1, B, 9 - S + 1, 0.9), R(S, 6.3, 9, 0.9)], c: ["tl"] },
  "3": { w: 9, add: [box(9)], cut: [R(-1, B, 9 - S + 1, 0.9), R(-1, 6.3, 9 - S + 1, 0.9)], c: ["tl"] },
  "4": { w: 9.5, add: [box(9.5)], cut: [R(S, -1, 9.5 - 2 * S, 5.2), R(-1, 6.8, 9.5 - S + 1, 4)], c: ["tl"] },
  "5": { w: 9, add: [box(9)], cut: [R(S, B, 9, 0.9), R(-1, 6.3, 9 - S + 1, 0.9)], c: ["tl"] },
  "6": { w: 9.5, add: [box(9.5)], cut: [R(S, B, 9.5, 0.9), R(S, 6.3, 9.5 - 2 * S, 0.9)], c: ["tl"] },
  "7": { w: 9.5, add: [R(0, 0, 9.5, B), P([[9.5 - 4.2, 2], [9.5, 2], [4.4, H], [0.2, H]])], c: ["tl"] },
  "8": { w: 9.5, add: [box(9.5)], cut: [R(S, 2.9, 9.5 - 2 * S, 0.8), R(S, 6.3, 9.5 - 2 * S, 0.8)], c: ["tl", "br"] },
  "9": { w: 9.5, add: [box(9.5)], cut: [R(S, 2.8, 9.5 - 2 * S, 0.9), R(-1, 6.3, 9.5 - S + 1, 0.9)], c: [["br", CUT]] },
  ".": { w: 3.6, add: [R(0, 6.4, 3.6, 3.6)], c: [["tl", 1.4]] },
  ",": { w: 3.6, add: [R(0, 6.4, 3.6, 3.6), P([[0, 9.4], [3.6, 9.4], [0.2, 12.6]])], c: [["tl", 1.4]] },
  ":": { w: 3.6, add: [R(0, 1.8, 3.6, 3.2), R(0, 6.8, 3.6, 3.2)], c: [] },
  "-": { w: 7, add: [R(0, 3.8, 7, 2.8)], c: [] },
  "+": { w: 9, add: [R(3, 1, 3, 8), R(0, 3.5, 9, 3)], c: [] },
  "!": { w: 3.6, add: [R(0, 0, 3.6, 6.2), R(0, 7.2, 3.6, 2.8)], c: [["tl", 1.6]] },
  "?": { w: 9, add: [R(0, 0, 9, B), R(9 - S, 0, S, 6), R(2.8, 3.4, 9 - 2.8, 2.6), R(2.8, 3.4, 3.4, 3.2), R(2.8, 7.2, 3.4, 2.8)], c: ["tl"] },
  "/": { w: 7.6, add: [P([[7.6 - 4, 0], [7.6, 0], [4, H], [0, H]])], c: [] },
  "'": { w: 3.6, add: [R(0, 0, 3.6, 4.4)], c: [["bl", 1.8]] },
  "#": { w: 11, add: [R(2.2, 0, 2.6, H), R(6.2, 0, 2.6, H), R(0, 2.8, 11, 2), R(0, 5.6, 11, 2)], c: [] },
  "&": { w: 11.5, add: [R(0, 0, 8.4, H), P([[5.6, 4.4], [9.6, 4.4], [11.5, H], [11.5 - 4, H]])], cut: [R(S, 2.9, 1.5, 0.9), R(S, 6.2, 1.5, 0.9), P([[8.4 - 0.0, -1], [8.4 + 3, -1], [8.4 + 3, 4.4], [8.4, 4.4]]), R(8.4 - 0.01, 5.8, 0.02, 0.02)], c: ["tl"] },
  "·": { w: 3.6, add: [R(0, 3.2, 3.6, 3.6)], c: [] },
  "→": { w: 10, add: [R(0, 3.8, 6.4, 2.8), P([[5, 0.4], [10, 5.2], [5, 10]])], c: [] },
};

const f = (n: number) => Math.round(n * 1000) / 1000;
function rings(g: Geom) {
  return g.map((poly) => {
    const clean = (r: Pt[]) => {
      let p = r.slice(0, -1).map(([x, y]) => [f(x), f(y)] as Pt);
      p = p.filter((q, i) => {
        const a = p[(i + p.length - 1) % p.length]!;
        const b = p[(i + 1) % p.length]!;
        return Math.abs((q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0])) > 1e-6;
      });
      return p;
    };
    return { outer: clean(poly[0]!), holes: poly.slice(1).map(clean) };
  });
}

const out: Record<string, { w: number; shapes: ReturnType<typeof rings> }> = {};
for (const [k, s] of Object.entries(G)) out[k] = { w: s.w, shapes: rings(build(s)) };
writeFileSync("app/src/lib/blockfont-data.ts", `// Generated by scripts/gen-blockfont.mts. Do not edit by hand.\nexport const GLYPH_DATA: Record<string, { w: number; shapes: { outer: [number, number][]; holes: [number, number][][] }[] }> = ${JSON.stringify(out)};\n`);
console.log("glyphs:", Object.keys(out).length);
