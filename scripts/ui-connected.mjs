// Screenshots the wallet pages in their connected state.  BASE=... KEY=merchant|lender|verifier|auditor|payer1 OUT=dir node scripts/ui-connected.mjs path:name ...
import { readFileSync, mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { injectWallet } from "./test-wallet.mjs";
const BASE = process.env.BASE, OUT = process.env.OUT, who = process.env.KEY || "merchant";
const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
const pk = who === "lender" ? process.env.PRIVATE_KEY : keys[who];
mkdirSync(OUT, { recursive: true });
const b = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox"] });
for (const spec of process.argv.slice(2)) {
  const [path, name, width = "1440"] = spec.split(":");
  const p = await b.newPage();
  await p.setViewport({ width: +width, height: 900, isMobile: +width < 500 });
  await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await injectWallet(p, pk);
  await p.goto(BASE + path, { waitUntil: "load" });
  await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => /connect wallet/i.test(x.innerText))?.click());
  await new Promise((r) => setTimeout(r, 14000));
  await p.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
  await p.close();
}
await b.close();
