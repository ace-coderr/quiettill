// Screenshots every page at 1440 px and 375 px into a folder.
//   BASE=https://quiettill.vercel.app OUT=reports/ui-before node scripts/ui-shots.mjs
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE || "https://quiettill.vercel.app";
const OUT = process.env.OUT || "reports/ui-shots";
const BROWSER = process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const SETTLE = Number(process.env.SETTLE || 5000);
const PAGES = [
  ["home", "/"], ["pay", "/pay/1/19#amount=1"], ["till", "/merchant"], ["books", "/merchant/books"], ["advance", "/merchant/advance"],
  ["access", "/merchant/access"], ["lender", "/lender"], ["proofs", "/proofs"], ["verify", "/verify"], ["verify-receipt", "/verify/1"],
  ["audit", "/audit"], ["tour", "/tour"], ["try", "/try"], ["docs", "/docs"], ["trust", "/trust"], ["404", "/this-page-does-not-exist"],
];
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const RM = process.env.RM === "1"; // emulate reduced motion so every scroll-driven block shows in a full-page shot
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(",") : ["1440", "375"];
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [w, h, tag] of [[1440, 900, "1440"], [375, 812, "375"]].filter((x) => WIDTHS.includes(x[2]))) {
  for (const [name, path] of PAGES.filter((p) => !ONLY || ONLY.includes(p[0]))) {
    const page = await browser.newPage();
    await page.setViewport(tag === "375" ? { width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { width: w, height: h });
    if (RM) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.goto(BASE + path, { waitUntil: "networkidle2", timeout: 90000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, SETTLE));
    // scroll through once so scroll-driven reveals have run, then back to top
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo(0, 0); });
    await new Promise((r) => setTimeout(r, 800));
    await page.screenshot({ path: `${OUT}/${name}-${tag}.png`, fullPage: true }).catch((e) => console.log(name, tag, e.message.slice(0, 60)));
    await page.close();
  }
}
await browser.close();
console.log("done", OUT);
