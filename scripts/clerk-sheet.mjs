// Design sheet for the Clerk mascot: three original cash-register robots, five poses each, as flat-3D SVG art.
//   node scripts/clerk-sheet.mjs          writes reports/clerk-sheet.svg and reports/clerk-sheet.png
// Every shape is a box with a front face and a darker side face (the same extrusion as the block lettering).
import { writeFileSync, readdirSync, rmSync } from "node:fs";
import puppeteer from "puppeteer-core";

const K = { ink: "#000", front: "#f4f4f4", side: "#9c9c9c", dark: "#161616", dark2: "#2c2c2c", seal: "#ff4a1c", sealSide: "#a82a0a", cyan: "#22d3ee", paper: "#ffffff", glass: "#031418" };
const SW = 3; // one outline weight everywhere
const r1 = (n) => Math.round(n * 10) / 10;

// ---- geometry -------------------------------------------------------------------------------------------------
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  const up = [];
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const poly = (pts) => pts.map((p) => `${r1(p[0])},${r1(p[1])}`).join(" ");
function frontPts(x, y, w, h, cut) {
  return cut ? [[x + cut, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y + cut]] : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}
/** Flat 3D box: the side face runs down and to the right, one chamfer on the top-left. */
function box(x, y, w, h, d, { f = K.front, s = K.side, cut = 0, sw = SW } = {}) {
  const fp = frontPts(x, y, w, h, cut);
  let out = "";
  if (d > 0) out += `<polygon points="${poly(hull([...fp, ...fp.map(([a, b]) => [a + d, b + d])]))}" fill="${s}" stroke="${K.ink}" stroke-width="${sw}" stroke-linejoin="miter"/>`;
  out += `<polygon points="${poly(fp)}" fill="${f}" stroke="${K.ink}" stroke-width="${sw}" stroke-linejoin="miter"/>`;
  return out;
}
const rect = (x, y, w, h, fill, extra = "") => `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" fill="${fill}" ${extra}/>`;

// ---- parts ----------------------------------------------------------------------------------------------------
function eyes(spec, pose, scr) {
  const { xs, y, w, h } = spec.eyes;
  const cx = scr.x + scr.w / 2;
  let g = "";
  const eye = (x, yy, ww, hh, o = 1) => rect(x, yy, ww, hh, K.cyan, `rx="${Math.min(ww, hh) * 0.22}" opacity="${o}"`) + (o > 0.9 ? rect(x + ww * 0.16, yy + hh * 0.14, ww * 0.26, Math.min(hh * 0.2, ww * 0.26), "#fff", 'opacity="0.9"') : "");
  if (pose === "idle") xs.forEach((x) => (g += eye(x, y, w, h)));
  if (pose === "scan") xs.forEach((x) => (g += eye(x + 5, y + h * 0.3, w, h * 0.42)));
  if (pose === "success") xs.forEach((x) => (g += `<path d="M${r1(x)} ${r1(y + h * 0.72)} L${r1(x + w / 2)} ${r1(y + h * 0.22)} L${r1(x + w)} ${r1(y + h * 0.72)}" fill="none" stroke="${K.cyan}" stroke-width="${r1(w * 0.3)}" stroke-linecap="square" stroke-linejoin="miter"/>`));
  if (pose === "load") {
    const lead = -(w * 0.45);
    xs.forEach((x) => (g += eye(x + w * 0.9, y, w, h, 0.16) + eye(x + w * 0.45, y, w, h, 0.32)));
    xs.forEach((x) => (g += eye(x + lead, y, w, h)));
    g += `<path d="M${r1(cx - 7)} ${r1(y + h + 9)} l-10 0 m6 -4 l-6 4 l6 4 M${r1(cx + 7)} ${r1(y + h + 9)} l10 0 m-6 -4 l6 4 l-6 4" fill="none" stroke="${K.cyan}" stroke-width="2.6"/>`;
  }
  if (pose === "error") {
    const bw = Math.max(10, w * 0.5), top = y - 2, bh = h * 0.74;
    g += rect(cx - bw / 2, top, bw, bh, K.seal) + rect(cx - bw / 2, top + bh + 6, bw, bw, K.seal);
  }
  return g;
}

function ticker(t, id) {
  return rect(t.x, t.y, t.w, t.h, K.glass, `stroke="${K.cyan}" stroke-opacity="0.5" stroke-width="1.6"`) +
    `<text x="${r1(t.x + 3)}" y="${r1(t.y + t.h * 0.72)}" font-family="JetBrains Mono, Consolas, monospace" font-size="${r1(t.h * 0.62)}" fill="${K.cyan}" fill-opacity="0.62" textLength="${r1(t.w - 6)}" lengthAdjust="spacingAndGlyphs">${id}</text>`;
}

function keypad(k, pose) {
  let g = rect(k.x, k.y, k.w, k.h, K.dark, `stroke="${K.ink}" stroke-width="${SW}"`);
  const gap = 3, kw = (k.w - gap * (k.cols + 1)) / k.cols, kh = (k.h - gap * (k.rows + 1)) / k.rows;
  for (let r = 0; r < k.rows; r++) for (let c = 0; c < k.cols; c++) {
    const hot = r === k.rows - 1 && c === k.cols - 1;
    g += rect(k.x + gap + c * (kw + gap), k.y + gap + r * (kh + gap), kw, kh, hot ? (pose === "error" ? K.seal : K.cyan) : "#8d8d8d");
  }
  return g;
}

function paper(p, mode) {
  const { x, y, w, len } = p;
  if (mode === "none") return "";
  const L = mode === "tab" ? 9 : len;
  const teeth = Math.max(3, Math.round(w / 6));
  let d = `M${x} ${y} H${x + w} V${y + L}`;
  if (mode !== "tab") for (let i = 0; i < teeth; i++) d += ` l${-w / teeth / 2} 5 l${-w / teeth / 2} -5`;
  else d += ` H${x}`;
  d += " Z";
  let g = `<path d="${d}" fill="${K.paper}" stroke="${K.ink}" stroke-width="${SW - 0.4}" stroke-linejoin="miter"/>`;
  if (mode === "full") {
    const lx = x + 5, lw = w - 10;
    for (let i = 0; i < 4; i++) g += rect(lx, y + 8 + i * 8, i % 2 ? lw * 0.6 : lw, 3, "#9a9a9a");
    g += rect(lx, y + 42 - (w > 30 ? 0 : 4), lw, 6, K.seal);
    g += `<path d="M${lx + 1} ${y + L - 12} l4 4 l9 -9" fill="none" stroke="#000" stroke-width="3"/>`;
  }
  return g;
}

function slot(s) {
  return rect(s.x, s.y, s.w, s.h, K.ink);
}

function flame(x, w, y, len, big) {
  if (len <= 0) return "";
  const cx = x + w / 2;
  return `<polygon points="${poly([[x + 3, y], [x + w - 3, y], [cx, y + len]])}" fill="${K.seal}" stroke="${K.ink}" stroke-width="2"/>` +
    `<polygon points="${poly([[x + w * 0.3, y], [x + w * 0.7, y], [cx, y + len * 0.55]])}" fill="#ffe08a"/>` + (big ? rect(cx - 2, y + len + 5, 4, 4, K.cyan) : "");
}

function scanner(x, y, w, h) {
  return box(x, y, w, h, 5, { f: K.dark2, s: "#0a0a0a" }) + rect(x + w, y + h * 0.22, 6, h * 0.56, K.cyan, `stroke="${K.ink}" stroke-width="2"`);
}

// ---- one robot ------------------------------------------------------------------------------------------------
function robot(spec, pose) {
  const S = spec, hd = S.head, bd = S.body, dr = S.drawer;
  const ground = 292;
  let g = "";
  const arms = { L: pose === "success" ? "up" : "down", R: pose === "scan" ? "out" : "down" };
  const sealed = pose === "error";

  // thrusters / feet
  if (S.feet.kind === "boots") {
    S.feet.items.forEach((f) => {
      const fl = { idle: 12, scan: 18, success: 26, error: 0, load: 8 }[pose];
      g += flame(f.x + 6, f.w - 12, f.y + f.h, fl, pose === "success");
      g += box(f.x, f.y, f.w, f.h, 7, { f: K.dark2, s: "#0a0a0a" }) + rect(f.x + 5, f.y + f.h - 5, f.w - 10, 3, K.cyan, 'opacity="0.8"');
    });
  } else {
    S.feet.legs.forEach((l) => (g += box(l.x, l.y, l.w, l.h, 5, { f: K.front, s: K.side })));
    S.feet.items.forEach((f) => (g += box(f.x, f.y, f.w, f.h, 6, { f: K.dark2, s: "#0a0a0a" })));
  }

  // left arm (behind the body)
  const aL = S.armL;
  const lyUp = aL.y - (S.upLift || 62);
  if (arms.L === "down") g += box(aL.x, aL.y, aL.w, aL.h, aL.d, { cut: 0 }) + box(aL.x - 2, aL.y + aL.h - 6, aL.w + 4, 12, 4, { f: K.dark2, s: "#0a0a0a" });
  else g += box(aL.x + (S.upDx || 0), lyUp, aL.w, aL.h, aL.d) + box(aL.x + (S.upDx || 0) - 2, lyUp - 6, aL.w + 4, 12, 4, { f: K.dark2, s: "#0a0a0a" });

  // body
  g += box(bd.x, bd.y, bd.w, bd.h, bd.d, { cut: bd.cut || 0 });
  g += keypad(S.keypad, pose);
  g += slot(S.slot);
  if (S.chest) g += ticker(S.chest, "9F3A 07C1 D2B8 E41C 5A90");
  g += box(dr.x, dr.y, dr.w, dr.h, dr.d, { f: K.seal, s: K.sealSide }) + rect(dr.x + dr.w * 0.3, dr.y + dr.h * 0.38, dr.w * 0.4, 4, K.ink);
  if (sealed) g += rect(dr.x + 2, dr.y + dr.h - 3, dr.w - 4, 3, "#fff", 'opacity="0.5"');

  // neck + head
  if (S.neck) g += box(S.neck.x, S.neck.y, S.neck.w, S.neck.h, 4, { f: K.dark2, s: "#0a0a0a" });
  if (S.ears) S.ears.forEach((e) => (g += box(e.x, e.y, e.w, e.h, 5, { f: K.dark2, s: "#0a0a0a" })));
  if (S.antenna) {
    const a = S.antenna;
    g += rect(a.x - 3, a.y, 6, a.h + 4, K.front, `stroke="${K.ink}" stroke-width="2.5"`) + box(a.x - 8, a.y - 10, 16, 12, 4, { f: pose === "error" ? K.seal : pose === "success" ? K.cyan : K.seal, s: pose === "success" ? "#0b7f92" : K.sealSide });
    if (pose === "error") g += `<path d="M${a.x - 18} ${a.y - 4} l-7 -4 m7 8 l-9 1 M${a.x + 18} ${a.y - 4} l7 -4 m-7 8 l9 1" stroke="${K.seal}" stroke-width="3" fill="none"/>`;
  }
  g += box(hd.x, hd.y, hd.w, hd.h, hd.d, { cut: hd.cut });
  const sc = S.screen;
  g += rect(sc.x, sc.y, sc.w, sc.h, K.glass, `stroke="${sealed ? K.seal : K.cyan}" stroke-width="3"`);
  if (S.ticker) g += ticker(S.ticker, "9F3A 07C1 D2B8 E41C 5A90 3B7F");
  g += eyes(S, pose, sc);

  // right arm (in front of the body edge)
  const aR = S.armR;
  let beam = "";
  if (arms.R === "down") {
    g += box(aR.x, aR.y, aR.w, aR.h, aR.d) + scanner(aR.x - 6, aR.y + aR.h - 6, aR.w + 10, 16);
  } else {
    const len = S.forearm;
    g += box(aR.x, aR.y, len, aR.w, aR.d);
    const sx = aR.x + len, sy = aR.y - 9;
    g += scanner(sx, sy, 24, aR.w + 18);
    const bx = sx + 24 + 6, by = sy + (aR.w + 18) / 2;
    const end = S.beamEnd;
    beam = `<polygon points="${poly([[bx, by - 3], [end, by - 22], [end, by + 22], [bx, by + 3]])}" fill="${K.cyan}" fill-opacity="0.22"/>` +
      `<line x1="${bx}" y1="${by}" x2="${end}" y2="${by}" stroke="${K.cyan}" stroke-width="3.5"/>` +
      `<rect x="${end}" y="${by - 24}" width="26" height="48" fill="none" stroke="${K.cyan}" stroke-width="2.4" stroke-dasharray="5 4"/>` +
      [[end, by - 24], [end + 26, by - 24], [end, by + 24], [end + 26, by + 24]].map(([x, y]) => `<path d="M${x - 4} ${y} h8 M${x} ${y - 4} v8" stroke="${K.cyan}" stroke-width="2.4"/>`).join("");
  }
  g += beam;
  g += paper(S.paper, pose === "success" ? "full" : "tab");
  if (pose === "success") {
    const cxh = hd.x + hd.w / 2;
    const c = [[hd.x - 34, hd.y + 6, K.seal], [hd.x + hd.w + 28, hd.y + 2, K.cyan], [hd.x + hd.w + 40, hd.y + 70, K.seal], [hd.x - 40, hd.y + 78, K.cyan], [cxh + 20, hd.y - 30, K.seal], [cxh - 54, hd.y - 24, K.cyan], [hd.x + hd.w + 14, hd.y + 128, K.cyan]];
    c.forEach(([x, y, f], i) => (g += rect(x, y, 9, 6, f, `transform="rotate(${i * 37} ${x + 4} ${y + 3})"`)));
  }
  return g;
}

// ---- the three designs ----------------------------------------------------------------------------------------
const V1 = {
  name: "COMPACT", note: "Huge head, tiny body, stubby thrusters", ox: 0, upDx: -20, upLift: 58,
  head: { x: 44, y: 30, w: 152, h: 122, d: 16, cut: 28 }, screen: { x: 56, y: 42, w: 128, h: 98 },
  ticker: { x: 66, y: 118, w: 108, h: 15 }, eyes: { xs: [72, 132], y: 52, w: 36, h: 50 },
  antenna: { x: 120, y: 18, h: 12 },
  body: { x: 70, y: 160, w: 100, h: 70, d: 14 }, keypad: { x: 78, y: 168, w: 42, h: 34, cols: 3, rows: 3 },
  slot: { x: 128, y: 174, w: 30, h: 7 }, paper: { x: 131, y: 181, w: 24, len: 60 }, drawer: { x: 76, y: 208, w: 88, h: 16, d: 6 },
  armL: { x: 46, y: 168, w: 18, h: 40, d: 8 }, armR: { x: 186, y: 168, w: 18, h: 40, d: 8 }, forearm: 50, beamEnd: 296,
  feet: { kind: "boots", items: [{ x: 78, y: 238, w: 30, h: 16 }, { x: 132, y: 238, w: 30, h: 16 }] },
};
const V2 = {
  name: "SLEEK", note: "Tall and slim, chest ticker, long legs", ox: 0, upDx: -2, upLift: 80,
  head: { x: 88, y: 26, w: 76, h: 86, d: 12, cut: 16 }, screen: { x: 97, y: 35, w: 58, h: 68 },
  eyes: { xs: [103, 131], y: 44, w: 16, h: 34 },
  antenna: { x: 126, y: 16, h: 10 }, neck: { x: 110, y: 112, w: 32, h: 12 },
  body: { x: 80, y: 124, w: 92, h: 118, d: 12 }, chest: { x: 88, y: 132, w: 76, h: 20 },
  keypad: { x: 88, y: 160, w: 42, h: 52, cols: 3, rows: 4 }, slot: { x: 136, y: 168, w: 28, h: 6 }, paper: { x: 138, y: 174, w: 24, len: 62 },
  drawer: { x: 86, y: 216, w: 80, h: 20, d: 6 },
  armL: { x: 62, y: 132, w: 12, h: 100, d: 6 }, armR: { x: 188, y: 132, w: 12, h: 100, d: 6 }, forearm: 66, beamEnd: 318,
  feet: { kind: "legs", legs: [{ x: 100, y: 244, w: 12, h: 32 }, { x: 140, y: 244, w: 12, h: 32 }], items: [{ x: 92, y: 274, w: 30, h: 12 }, { x: 132, y: 274, w: 30, h: 12 }] },
};
const V3 = {
  name: "BLOCKY", note: "Wide slabs, one big cut, boot thrusters", ox: 0, upDx: 0, upLift: 62,
  head: { x: 52, y: 28, w: 150, h: 108, d: 18, cut: 32 }, ticker: { x: 62, y: 36, w: 130, h: 16 }, screen: { x: 62, y: 58, w: 130, h: 68 },
  eyes: { xs: [82, 140], y: 66, w: 34, h: 44 }, ears: [{ x: 28, y: 66, w: 20, h: 34 }, { x: 224, y: 66, w: 20, h: 34 }],
  body: { x: 32, y: 146, w: 186, h: 94, d: 18 }, keypad: { x: 44, y: 156, w: 76, h: 50, cols: 4, rows: 3 },
  slot: { x: 134, y: 164, w: 50, h: 8 }, paper: { x: 142, y: 172, w: 34, len: 58 }, drawer: { x: 42, y: 212, w: 166, h: 22, d: 8 },
  armL: { x: 2, y: 156, w: 24, h: 66, d: 10 }, armR: { x: 240, y: 156, w: 24, h: 66, d: 10 }, forearm: 52, beamEnd: 330,
  feet: { kind: "boots", items: [{ x: 46, y: 248, w: 58, h: 20 }, { x: 142, y: 248, w: 58, h: 20 }] },
};

const POSES = [["idle", "IDLE"], ["scan", "SCANNING"], ["success", "SUCCESS"], ["error", "ERROR"], ["load", "LOADING"]];
const VB = [0, 0, 380, 310];

function cell(spec, pose, x, y, scale, label) {
  return `<g transform="translate(${x} ${y}) scale(${scale})">${robot(spec, pose)}</g>`;
}

// ---- the sheet ------------------------------------------------------------------------------------------------
const colW = 350, rowH = 330, left = 190, top = 124;
const W = left + colW * 5 + 230, H = top + rowH * 3 + 20;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Space Grotesk, Helvetica, Arial, sans-serif">`;
svg += rect(0, 0, W, H, "#000");
svg += `<text x="30" y="44" fill="#fff" font-size="28" font-weight="700">Clerk, three versions</text>`;
svg += `<text x="30" y="74" fill="#d0d0d0" font-size="16">Screen head, cyan eyes, till keypad, vermilion drawer, receipt slot, scanner arm, thrusters or feet. Flat 3D: front face and a darker side face.</text>`;
POSES.forEach(([, label], i) => (svg += `<text x="${left + i * colW + 130}" y="${top - 8}" fill="#fff" font-size="17" font-weight="700" letter-spacing="2.5" text-anchor="middle">${label}</text>`));
svg += `<text x="${left + colW * 5 + 70}" y="${top - 8}" fill="#fff" font-size="17" font-weight="700" letter-spacing="2.5" text-anchor="middle">AT 48 PX</text>`;
[V1, V2, V3].forEach((v, r) => {
  const y = top + r * rowH;
  if (r) svg += `<line x1="30" y1="${y - 6}" x2="${W - 30}" y2="${y - 6}" stroke="#fff" stroke-opacity="0.22"/>`;
  svg += `<text x="30" y="${y + 56}" fill="${K.seal}" font-size="56" font-weight="700">${r + 1}</text>`;
  svg += `<text x="30" y="${y + 92}" fill="#fff" font-size="20" font-weight="700" letter-spacing="2">${v.name}</text>`;
  const words = v.note.split(", ");
  words.forEach((t, i) => (svg += `<text x="30" y="${y + 118 + i * 21}" fill="#d0d0d0" font-size="15">${t}</text>`));
  POSES.forEach(([p], i) => (svg += cell(v, p, left + i * colW - 30, y, 1)));
  // small sizes, the same art scaled down: 48px and 96px tall
  const sx = left + colW * 5 - 4;
  svg += cell(v, "idle", sx, y + 70, 48 / 310);
  svg += cell(v, "success", sx + 70, y + 70, 48 / 310);
  svg += cell(v, "idle", sx + 8, y + 160, 96 / 310);
});
svg += "</svg>";
writeFileSync("reports/clerk-sheet.svg", svg);

// render with the site's own fonts
const dir = (pkg) => `node_modules/${pkg}/files`;
const find = (pkg, re) => readdirSync(`app/${dir(pkg)}`).find((f) => re.test(f));
const grot = find("@fontsource-variable/space-grotesk", /latin-wght-normal\.woff2$/);
const mono = find("@fontsource/jetbrains-mono", /latin-400-normal\.woff2$/);
const abs = (p) => "file:///" + process.cwd().replace(/\\/g, "/") + "/app/" + p;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:"Space Grotesk";src:url("${abs(dir("@fontsource-variable/space-grotesk") + "/" + grot)}");font-weight:300 700}
@font-face{font-family:"JetBrains Mono";src:url("${abs(dir("@fontsource/jetbrains-mono") + "/" + mono)}")}
html,body{margin:0;background:#000}</style>${svg}`;
const b = await puppeteer.launch({ executablePath: process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox", "--allow-file-access-from-files"] });
const p = await b.newPage();
await p.setViewport({ width: Math.ceil(W), height: Math.ceil(H), deviceScaleFactor: 1 });
writeFileSync("reports/_clerk.html", html);
await p.goto("file:///" + process.cwd().replace(/\\/g, "/") + "/reports/_clerk.html", { waitUntil: "load" });
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: "reports/clerk-sheet.png" });
await b.close();
rmSync("reports/_clerk.html");
console.log("wrote reports/clerk-sheet.png", W, "x", H);
