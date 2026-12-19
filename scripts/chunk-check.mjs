// Which scripts load on first paint, per page, and whether any of them carry the wallet stack or the encryption SDK. BASE env.
import puppeteer from "puppeteer-core";
const BASE = process.env.BASE || "http://localhost:3311";
const PAGES = (process.env.PAGES || "/,/tour,/docs,/trust,/try,/this-page-does-not-exist,/pay/1/19#amount=1,/merchant/books").split(",");
const b = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox"] });
for (const path of PAGES) {
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 800, isMobile: true });
  const seen = [];
  p.on("response", async (r) => { const u = r.url(); if (/\/_next\/static\/(chunks|media)\/.*\.(js|wasm)/.test(u) || /\.wasm/.test(u)) { let n = 0; try { n = (await r.buffer()).length; } catch {} seen.push([u.split("/").pop(), n, /\.wasm/.test(u)]); } });
  await p.goto(BASE + path, { waitUntil: "load" }); await new Promise((r) => setTimeout(r, 2500));
  const marks = await p.evaluate(async () => {
    const urls = performance.getEntriesByType("resource").filter((e) => /\.js/.test(e.name)).map((e) => e.name);
    const out = { wagmi: 0, zama: 0, tfhe: 0 };
    for (const u of urls) { const t = await fetch(u).then((r) => r.text()).catch(() => ""); if (/wagmi/.test(t)) out.wagmi++; if (/ZamaProvider|zama-fhe|relayer-sdk/i.test(t)) out.zama++; if (/tfhe/i.test(t)) out.tfhe++; }
    return out;
  });
  const total = seen.reduce((a, s) => a + s[1], 0);
  console.log(path.padEnd(28), "scripts", String(seen.length).padStart(3), "KB", String(Math.round(total / 1024)).padStart(6), "wasm", seen.filter((s) => s[2]).length, JSON.stringify(marks));
  await p.close();
}
await b.close();
