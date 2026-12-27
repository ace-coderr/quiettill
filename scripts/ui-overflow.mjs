// Horizontal-overflow and hero-clearance check on every page at several widths. node scripts/ui-overflow.mjs  (BASE env)
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE || "http://localhost:3311";
const PAGES = ["/", "/pay/1/19#amount=1", "/merchant", "/merchant/books", "/merchant/advance", "/merchant/access", "/lender", "/proofs", "/verify", "/verify/1", "/audit", "/tour", "/try", "/docs", "/trust", "/this-page-does-not-exist"];
const WIDTHS = (process.env.WIDTHS || "320,375,414,768,1024,1280,1440,1920").split(",").map(Number);
const b = await puppeteer.launch({ executablePath: process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox"] });
let bad = 0;
for (const w of WIDTHS) {
  const p = await b.newPage(); await p.setViewport({ width: w, height: 900, isMobile: w < 500 });
  await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  for (const path of PAGES) {
    await p.goto(BASE + path, { waitUntil: "load" }).catch(() => {}); await new Promise((r) => setTimeout(r, 700));
    const r = await p.evaluate(() => {
      const W = innerWidth, out = [];
      const clipped = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a); if (/(hidden|clip|auto|scroll)/.test(o.overflowX)) return true; } return false; };
      for (const el of document.querySelectorAll("body *")) {
        const cs = getComputedStyle(el); if (cs.position === "fixed" || cs.display === "none" || cs.visibility === "hidden") continue;
        const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        if ((r.right > W + 1 || r.left < -1) && !clipped(el) && !el.closest("svg") && !el.closest(".sr, .peek, .hero-stage, .hero-clerk")) out.push((el.className?.toString?.() || el.tagName).slice(0, 40) + ` [${Math.round(r.left)},${Math.round(r.right)}]`);
      }
      const st = document.querySelector(".hero-copy .status");
      const word = document.querySelector(".poster-wide, .poster-tall:not([style*=none])");
      const vis = [...document.querySelectorAll(".poster")].find((e) => e.getBoundingClientRect().width > 0);
      const nav = document.querySelector(".navbar")?.getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth, W, out: out.slice(0, 4), statusClipped: st ? st.scrollWidth > st.clientWidth + 1 : false, clear: vis && nav ? Math.round(vis.getBoundingClientRect().top - nav.bottom) : null };
    });
    if (r.sw > r.W || r.out.length || r.statusClipped || (r.clear !== null && r.clear < 8)) { bad++; console.log(w, path, JSON.stringify(r)); }
  }
  await p.close();
}
console.log(bad ? `${bad} problem(s)` : "no horizontal overflow, status line fits, wordmark clears the bar");
await b.close();
