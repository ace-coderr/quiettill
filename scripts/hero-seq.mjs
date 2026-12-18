// Frames of the hero sequence. node scripts/hero-seq.mjs <outDir> <width> <height> <ms,ms,...>   (BASE env, default localhost:3311)
import puppeteer from "puppeteer-core";
const [, , out, w, h, times] = process.argv;
const BASE = process.env.BASE || "http://localhost:3311";
const b = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox", "--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await b.newPage(); await p.setViewport({ width: +w, height: +h });
p.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 200)); });
await p.goto(BASE + "/", { waitUntil: "load" });
const t0 = Date.now();
for (const t of times.split(",").map(Number)) {
  const wait = t - (Date.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await p.screenshot({ path: `${out}/hero-${w}-${t}.png` });
  console.log(t, await p.evaluate(() => { const c = document.querySelector(".hero-clerk svg"); return c?.getAttribute("data-mood") + (c?.hasAttribute("data-land") ? " landed" : ""); }));
}
await b.close();
