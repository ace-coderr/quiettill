// Does the Quiet Route lock always match the switch? Real Chrome, a normal profile with a normal disk cache, no hard reloads.
// For each page: off -> on -> off -> visit another page -> reload -> new tab -> back button. At every step the page must hold the
// lock exactly when the switch is on, and reading the chain must work. Nothing is signed or sent.
//   BASE=http://localhost:3311 [PAGES=/try,/tour] [SKIP_ROUTED=1] node scripts/route-lock-test.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE || "http://localhost:3311";
const BROWSER = process.env.BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PAGES = (process.env.PAGES || "/try,/merchant,/pay/1/19,/tour").split(",");
const RPC = "https://bsc-testnet-rpc.publicnode.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const launch = (dir) =>
  puppeteer.launch({
    executablePath: BROWSER,
    headless: "new",
    userDataDir: dir,
    // puppeteer turns the back/forward cache off by default; people have it on
    ignoreDefaultArgs: ["--disable-back-forward-cache"],
    args: ["--no-first-run"],
  });

/** An XMLHttpRequest is never diverted, so it shows what the browser itself allows: the lock stops it before it leaves. */
const probe = (page) =>
  page.evaluate(
    (rpc) =>
      new Promise((done) => {
        let violated = false;
        const seen = (e) => (violated ||= e.effectiveDirective === "connect-src");
        document.addEventListener("securitypolicyviolation", seen);
        const x = new XMLHttpRequest();
        const end = (read) => setTimeout(() => (document.removeEventListener("securitypolicyviolation", seen), done({ locked: violated, read, pref: localStorage.getItem("qt:route") === "1" })), 30);
        x.onload = () => { try { end(JSON.parse(x.responseText).result); } catch { end(null); } };
        x.onerror = x.ontimeout = () => end(null);
        x.timeout = 20000;
        try {
          x.open("POST", rpc);
          x.setRequestHeader("content-type", "application/json");
          x.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }));
        } catch { end(null); }
      }),
    RPC,
  );

async function settle(page) {
  await page.waitForFunction(() => window.__quietRoute && document.querySelector(".qroute-chip"), { timeout: 30000 });
  await sleep(300);
}

async function flip(page, on) {
  if (!(await page.$(".qroute-panel"))) await page.click(".qroute-chip");
  await sleep(200);
  const box = await page.$(".qroute-panel input[type=checkbox]");
  const nav = page.waitForNavigation({ waitUntil: "load", timeout: 60000 });
  if (box) await box.click();
  else await page.evaluate(() => [...document.querySelectorAll(".qroute-panel button")].find((b) => /turn it off/i.test(b.innerText)).click());
  await nav;
  await settle(page);
  const pref = await page.evaluate(() => localStorage.getItem("qt:route") === "1");
  if (pref !== on) throw new Error("the switch did not change");
}

async function run(path) {
  const dir = mkdtempSync(join(tmpdir(), "qt-lock-"));
  const browser = await launch(dir);
  const out = [];
  try {
    let page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    const check = async (step, wantLock) => {
      const r = await probe(page);
      let ok = r.locked === wantLock && (wantLock ? r.read === null : r.read === "0x61");
      let note = "";
      if (wantLock && !process.env.SKIP_ROUTED) {
        const s = await page.waitForFunction(() => ["routed", "failed"].includes(window.__quietRoute.status) && window.__quietRoute.status, { timeout: 90000 }).then((h) => h.jsonValue()).catch(() => "no answer in 90s");
        const why = s === "routed" ? "" : await page.evaluate(() => document.querySelector(".qroute-panel .small.muted")?.innerText.slice(0, 160) ?? "");
        note = s === "routed" ? "routed read ok" : `mixnet: ${s} ${why}`; // "routed" is only set after a real chain read through the tunnel
      }
      const how = await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.type);
      out.push({ step, ok, note });
      console.log(`${ok ? "ok  " : "FAIL"} ${path.padEnd(10)} ${step.padEnd(22)} lock=${r.locked} direct read=${r.read ?? "refused"} (${how}) ${note}`);
    };
    const go = async (p) => (await page.goto(BASE + p, { waitUntil: "load", timeout: 60000 }), await settle(page));
    const other = path === "/tour" ? "/docs" : "/tour";
    await go(path); await check("off (first visit)", false);
    await flip(page, true); await check("switched on", true);
    await flip(page, false); await check("switched off", false);
    await go(other); await check("another page", false);
    await go(path); await check("back by address", false);
    await page.reload({ waitUntil: "load" }); await settle(page); await check("reload", false);
    const first = page;
    page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900 });
    await go(path); await check("new tab", false);
    await go(other);
    await page.goBack({ waitUntil: "load" }).catch(() => {}); await settle(page); await check("back button", false);
    // the reverse: a copy without the lock must never be used while it is on
    await go(other);
    await flip(page, true);
    await page.goBack({ waitUntil: "load" }).catch(() => {}); await sleep(1500); await settle(page); await check("on, then back button", true);
    await page.goForward({ waitUntil: "load" }).catch(() => {}); await sleep(1500); await settle(page); await check("on, then forward", true);
    await first.bringToFront(); page = first; await sleep(1500); await settle(page); await check("on, older open tab", true);
  } catch (e) {
    out.push({ step: "run", ok: false });
    console.log(`FAIL ${path} ${e.message}`);
  } finally {
    await browser.close();
    await sleep(500);
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  }
  return out;
}

const all = (await Promise.all(PAGES.map(run))).flat();
const bad = all.filter((x) => !x.ok).length;
const routed = all.filter((x) => x.note);
console.log(`\n${all.length - bad}/${all.length} checks passed` + (routed.length ? `; mixnet read worked in ${routed.filter((x) => x.note === "routed read ok").length}/${routed.length} loads with the switch on` : ""));
process.exit(bad ? 1 : 0);
