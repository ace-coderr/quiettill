// WCAG AA contrast check of every visible piece of text on every page, at desktop and phone width.
//   BASE=http://localhost:3311 [KEY=merchant|auditor|verifier|payer1] [WIDTHS=1440,375] node scripts/ui-contrast.mjs
// Text colour is composited over the real stack of backgrounds behind it (translucent layers are blended over white,
// the worst case). Disabled controls are skipped, as WCAG allows. Large text (24px, or 18.66px bold) needs 3:1, the rest 4.5:1.
import { readFileSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { injectWallet } from "./test-wallet.mjs";

const BASE = process.env.BASE || "http://localhost:3311";
const WIDTHS = (process.env.WIDTHS || "1440,375").split(",").map(Number);
const PAGES = (process.env.PAGES || "/,/pay/1/19#amount=1,/merchant,/merchant/books,/merchant/advance,/merchant/access,/lender,/proofs,/verify,/verify/1,/audit,/tour,/try,/docs,/trust,/nowhere").split(",");
const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
const b = await puppeteer.launch({ executablePath: process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox"] });
const all = [];
const lows = [];
let checked = 0;
for (const who of (process.env.KEY ? [process.env.KEY] : [""])) for (const w of WIDTHS) for (const path of PAGES) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: 900, isMobile: w < 500 });
  await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  if (who) await injectWallet(p, keys[who]);
  await p.goto(BASE + path, { waitUntil: "load", timeout: 90000 }).catch(() => {});
  if (who) await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => /connect wallet/i.test(x.innerText))?.click());
  await new Promise((r) => setTimeout(r, who ? 12000 : 4500));
  const res = await p.evaluate(() => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const a = m[1].split(/[ ,/]+/).map(Number); return [a[0], a[1], a[2], a.length > 3 ? a[3] : 1]; };
    const over = (top, bot) => { const a = top[3] + bot[3] * (1 - top[3]); if (a === 0) return [0, 0, 0, 0]; return [0, 1, 2].map((i) => (top[i] * top[3] + bot[i] * bot[3] * (1 - top[3])) / a).concat(a); };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (x, y) => { const a = lum(x), b2 = lum(y); return (Math.max(a, b2) + 0.05) / (Math.min(a, b2) + 0.05); };
    const bgOf = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== "none" && !/^linear-gradient\(.*\)$/.test(cs.backgroundImage)) { /* image: unknown */ }
        const bef = getComputedStyle(e, "::before");
        let c = parse(cs.backgroundColor);
        if (bef.content !== "none" && bef.position === "absolute" && parse(bef.backgroundColor)[3] > 0 && /^0px|^1px/.test(bef.top)) c = parse(bef.backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      let out = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i--) out = over(layers[i], out);
      return out;
    };
    const opacityOf = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; };
    const bad = [];
    const low = [];
    let n = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const t = walker.currentNode;
      const txt = t.textContent.replace(/\s+/g, " ").trim();
      if (!txt) continue;
      const el = t.parentElement;
      if (!el || seen.has(el + txt)) continue;
      if (el.closest(".sr, [aria-hidden=true], script, style, noscript, svg, canvas, [disabled], :disabled")) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const r = document.createRange(); r.selectNodeContents(t);
      const box = r.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      if (opacityOf(el) < 0.05) continue;
      const bg = bgOf(el);
      let fg = parse(cs.color);
      const op = opacityOf(el);
      fg = [fg[0], fg[1], fg[2], fg[3] * op];
      const eff = over(fg, bg);
      const rr = ratio(eff, bg);
      const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
      const need = px >= 24 || (px >= 18.66 && bold) ? 3 : 4.5;
      n++;
      low.push({ r: Math.round(rr * 100) / 100, t: txt.slice(0, 30), s: el.tagName.toLowerCase() + "." + String(el.className).split(" ")[0], px });
      if (rr < need) bad.push({ text: txt.slice(0, 48), ratio: Math.round(rr * 100) / 100, need, sel: el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""), fg: cs.color, bg: `rgb(${bg.slice(0, 3).map(Math.round)})`, px });
      if (px < 13.9 && !el.closest("svg")) bad.push({ text: txt.slice(0, 48), ratio: 0, need: 0, sel: "SIZE " + px + "px " + el.tagName.toLowerCase() + "." + String(el.className).split(" ")[0], fg: "", bg: "", px });
    }
    low.sort((a, b2) => a.r - b2.r);
    return { n, bad, low: low.slice(0, 3) };
  });
  checked += res.n;
  lows.push(...res.low.map((x) => ({ ...x, page: path, w })));
  for (const x of res.bad) all.push({ page: path, w, who, ...x });
  await p.close();
}
await b.close();
const uniq = new Map();
for (const x of all) { const k = x.sel + "|" + x.fg + "|" + x.bg; (uniq.get(k) ?? uniq.set(k, []).get(k)).push(x); }
console.log(`checked ${checked} text runs on ${PAGES.length} pages x ${WIDTHS.length} widths`);
console.log(`failures: ${all.length} (${uniq.size} distinct)`);
for (const [k, xs] of uniq) console.log(`  ${xs[0].ratio}:1 (needs ${xs[0].need}) ${k}  e.g. "${xs[0].text}" on ${[...new Set(xs.map((x) => x.page))].slice(0, 3).join(" ")} (${xs.length}x)`);
lows.sort((a, b2) => a.r - b2.r);
console.log("lowest measured:", lows.slice(0, 6).map((x) => `${x.r} ${x.s} "${x.t}" ${x.px}px ${x.page}@${x.w}`).join("\n  "));
writeFileSync(process.env.OUT || "reports/contrast.json", JSON.stringify({ checked, failures: all }, null, 1));
