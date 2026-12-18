// Sheet comparing the two display faces we are choosing between. node scripts/font-compare.mjs -> reports/font-compare.png
import puppeteer from "puppeteer-core";
import { writeFileSync, rmSync } from "node:fs";
const root = "file:///" + process.cwd().replace(/\\/g, "/") + "/node_modules/@fontsource/";
const phrases = ["QUIETTILL", "GET PAID. STAY QUIET.", "WHO SEES WHAT", "OPEN YOUR TILL."];
const panel = (cls, fam) => `<div class="p ${cls}" style="font-family:'${fam}'">${phrases.map((t) => `<div>${t}</div>`).join("")}</div>`;
const block = (name, fam, note) => `<section><h2>${name}<small>${note}</small></h2><div class="two">${panel("blk", fam)}${panel("ver", fam)}</div></section>`;
const html = `<!doctype html><meta charset=utf8><style>
@font-face{font-family:Tektur;src:url("${root}tektur/files/tektur-latin-900-normal.woff2");font-weight:900}
@font-face{font-family:RussoOne;src:url("${root}russo-one/files/russo-one-latin-400-normal.woff2")}
body{margin:0;background:#111;color:#fff;font-family:Arial;padding:28px;width:1500px}
h2{font:700 22px Arial;margin:0 0 10px;display:flex;gap:16px;align-items:baseline}h2 small{font-weight:400;font-size:15px;color:#bbb}
section{margin-bottom:34px}.two{display:grid;grid-template-columns:1fr 1fr;gap:0}
.p{padding:26px 28px;font-size:72px;line-height:.95;letter-spacing:-0.01em;text-transform:uppercase;font-weight:900}
.p div{margin:6px 0 18px;white-space:nowrap}.p div:nth-child(2),.p div:nth-child(3),.p div:nth-child(4){font-size:50px}
.blk{background:#000;color:#fff}.ver{background:#ff4a1c;color:#000}
</style>
${block("Tektur 900", "Tektur", "OFL, squared techno forms, chamfers and open counters")}
${block("Russo One", "RussoOne", "OFL, single weight, rounded heavy sans")}`;
writeFileSync("reports/_fc.html", html);
const b = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox", "--allow-file-access-from-files"] });
const p = await b.newPage(); await p.setViewport({ width: 1560, height: 900 });
await p.goto("file:///" + process.cwd().replace(/\\/g, "/") + "/reports/_fc.html"); await p.evaluate(() => document.fonts.ready); await new Promise((r) => setTimeout(r, 500));
await p.screenshot({ path: "reports/font-compare.png", fullPage: true });
await b.close(); rmSync("reports/_fc.html");
