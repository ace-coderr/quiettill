// Live pass against the deployed site with throwaway test wallets: connect from the nav on the home page, create an invoice on till 1,
// pay it from a second wallet, unlock the books, and flip Quiet Route. Spends only testnet BNB (a few transactions).
//   BASE=https://quiettill.vercel.app OUT=reports/live-pass-defer node scripts/live-pass.mjs   (STAGE=invoice|pay|books|route to run one part)
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { injectWallet } from "./test-wallet.mjs";
const BASE = process.env.BASE || "https://quiettill.vercel.app", OUT = process.env.OUT || "reports/live-pass-defer", STAGE = process.env.STAGE || "all";
const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: "new", args: ["--no-sandbox"] });
const log = (...a) => console.log(...a);
async function session(who, width = 1440) {
  const p = await b.newPage();
  await p.setViewport({ width, height: 900, isMobile: width < 500 });
  await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message));
  await injectWallet(p, keys[who], (...a) => log("  tx →", ...a));
  return p;
}
const until = async (p, fn, ms, label) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn).catch(() => false)) return true; await sleep(1000); } log("  timed out:", label); return false; };
const connectFromNav = async (p) => { await p.click(".navconnect"); await sleep(800); return p.evaluate(() => document.querySelector(".navwallet")?.innerText.replace(/\s+/g, " ")); };
const goClient = (p, href) => p.evaluate((h) => document.querySelector(`a[href="${h}"]`).click(), href);
let link = process.env.LINK || "";

if (STAGE === "all" || STAGE === "invoice") {
  log("1. merchant: connect from the nav on the home page");
  const p = await session("merchant");
  await p.goto(BASE + "/", { waitUntil: "load" }); await sleep(1500);
  log("  pill:", await connectFromNav(p));
  await p.screenshot({ path: `${OUT}/01-home-connected.png` });
  log("  open /merchant through the nav (client-side)");
  await goClient(p, "/merchant"); await sleep(3000);
  await until(p, () => !!document.querySelector('input[placeholder="25.00"]'), 90000, "invoice form");
  // test invoices go on till 1 only (tills 5, 2 and 4 stay in their demo states)
  const tills = await p.evaluate(() => [...document.querySelectorAll("select option")].map((o) => [o.value, o.textContent.trim()]));
  log("  tills in the picker:", JSON.stringify(tills));
  const one = tills.find(([, t]) => /#1\)/.test(t));
  if (!one) { log("  till 1 is not in the picker; stopping before any transaction"); process.exit(1); }
  await p.select("select", one[0]); await sleep(2500);
  log("  active till:", await p.evaluate(() => document.body.innerText.match(/Till:\s*[^\n]*/)?.[0]));
  await p.type('input[placeholder="25.00"]', "1");
  await p.screenshot({ path: `${OUT}/02-merchant-form.png` });
  await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => /^create invoice$/i.test(x.innerText.trim()))?.click());
  const ok = await until(p, () => !!document.querySelector('input[aria-label="Pay link"]') && /\/pay\//.test(document.querySelector('input[aria-label="Pay link"]').value), 240000, "pay link");
  link = ok ? await p.evaluate(() => document.querySelector('input[aria-label="Pay link"]').value) : "";
  log("  invoice link:", link || "none");
  await p.screenshot({ path: `${OUT}/03-invoice-created.png` });
  writeFileSync(`${OUT}/link.txt`, link);
  await p.close();
}
if ((STAGE === "all" || STAGE === "pay") && (link ||= readFileSync(`${OUT}/link.txt`, "utf8"))) {
  log("2. payer2: connect from the nav on the home page, then pay the link");
  const p = await session("payer2");
  await p.goto(BASE + "/", { waitUntil: "load" }); await sleep(1500);
  log("  pill:", await connectFromNav(p));
  await p.goto(link, { waitUntil: "load" }); await sleep(3000);
  log("  pill after hard load of the pay link:", await p.evaluate(() => document.querySelector(".navwallet")?.innerText.replace(/\s+/g, " ")));
  await until(p, () => [...document.querySelectorAll("button")].some((x) => /^pay this invoice$/i.test(x.innerText.trim()) && !x.disabled), 120000, "pay button enabled");
  await p.screenshot({ path: `${OUT}/04-pay-ready.png` });
  await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => /^pay this invoice$/i.test(x.innerText.trim()))?.click());
  const paid = await until(p, () => /Done\./.test(document.body.innerText) || /Already paid/.test(document.body.innerText), 300000, "paid");
  log("  paid:", paid);
  await p.screenshot({ path: `${OUT}/05-paid.png` });
  await p.close();
}
if (STAGE === "all" || STAGE === "books") {
  log("3. merchant: unlock the books");
  const p = await session("merchant");
  await p.goto(BASE + "/", { waitUntil: "load" }); await sleep(1200);
  await connectFromNav(p);
  await goClient(p, "/merchant/books"); await sleep(4000);
  await until(p, () => !!document.querySelector("select"), 60000, "till picker");
  await p.select("select", "1"); await sleep(3000);
  log("  active till:", await p.evaluate(() => document.body.innerText.match(/Till:\s*[^\n]*/)?.[0]));
  await until(p, () => [...document.querySelectorAll("button")].some((x) => /open my books/i.test(x.innerText) && !x.disabled), 120000, "open books button");
  await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => /open my books/i.test(x.innerText))?.click());
  const open = await until(p, () => /cUSDC/.test(document.querySelector("main")?.innerText ?? ""), 240000, "figures");
  log("  figures shown:", open);
  await p.screenshot({ path: `${OUT}/06-books-unlocked.png`, fullPage: true });
  await p.close();
}
if (STAGE === "all" || STAGE === "route") {
  log("4. Quiet Route on, then off (read-only)");
  const p = await session("merchant");
  await p.goto(BASE + "/tour", { waitUntil: "load" }); await sleep(1500);
  await p.click(".qroute-chip"); await sleep(500);
  await Promise.all([p.waitForNavigation({ waitUntil: "load", timeout: 60000 }).catch(() => {}), p.click(".qroute-switch input")]); await sleep(2000);
  const up = await until(p, () => window.__quietRoute?.status === "routed", 240000, "route up");
  log("  Quiet Route on, status:", await p.evaluate(() => window.__quietRoute?.status), "| tour live line:", await p.evaluate(() => document.querySelector("main")?.innerText.includes("Checking the chain") ? "still checking" : "ok"));
  await p.screenshot({ path: `${OUT}/07-route-on.png` });
  await p.click(".qroute-chip"); await sleep(400);
  await Promise.all([p.waitForNavigation({ waitUntil: "load", timeout: 60000 }).catch(() => {}), p.click(".qroute-switch input")]); await sleep(2500);
  log("  after switching off:", await p.evaluate(() => window.__quietRoute?.status ?? "off (no router)"));
  void up;
  await p.close();
}
await b.close();
