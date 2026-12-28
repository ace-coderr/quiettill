// Live pass for agent identity and one full payment with Quiet Route on, against the deployed site with throwaway test wallets.
//   GAS_GWEI=0.15 OUT=reports/live-pass-identity STAGE=ask|unregistered|inbox|approve|decrypt|invoice|pay node scripts/live-pass-identity.mjs
// Uses till 1 only. Spends only testnet BNB.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { injectWallet } from "./test-wallet.mjs";

const BASE = process.env.BASE || "https://quiettill.vercel.app", OUT = process.env.OUT || "reports/live-pass-identity", STAGE = process.env.STAGE || "ask";
const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
mkdirSync(OUT, { recursive: true });
const STATE = `${OUT}/run.json`;
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { txs: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const TILL = process.env.TILL || "1";
const b = await puppeteer.launch({ executablePath: process.env.BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new", args: ["--no-sandbox"] });

async function session(who, width = 1440) {
  const ctx = await b.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width, height: 900, isMobile: width < 500 });
  await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  p.on("pageerror", (e) => log("  page error:", e.message.slice(0, 200)));
  await injectWallet(p, keys[who], (_, to, hash) => {
    log("  tx", to, hash);
    (state.txs[STAGE] ||= []).push(hash);
    save();
  });
  await p.goto(BASE + "/", { waitUntil: "load" });
  await sleep(1500);
  // on a phone the connect control is inside the menu
  if (width < 500) {
    await p.click(".menubtn");
    await sleep(800);
    await p.evaluate(() => [...document.querySelectorAll(".mnav button")].find((x) => /^connect wallet$/i.test(x.innerText.trim()))?.click());
    await sleep(1000);
    await p.click(".mnav .menubtn");
  } else await p.click(".navconnect");
  await sleep(1000);
  return p;
}
const until = async (p, fn, ms, label, arg) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await p.evaluate(fn, arg).catch(() => false)) return true;
    await sleep(1000);
  }
  log("  timed out:", label);
  return false;
};
const press = (p, re) => p.evaluate((s) => [...document.querySelectorAll("button")].find((x) => new RegExp(s, "i").test(x.innerText.trim()) && !x.disabled)?.click(), re);
const enabled = (p, re, ms) => until(p, (s) => [...document.querySelectorAll("button")].some((x) => new RegExp(s, "i").test(x.innerText.trim()) && !x.disabled), ms, `button ${re}`, re);
const overflow = (p) => p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth));
const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  log(`  ${name}: overflow ${await overflow(p)}px`);
};
const agentText = (p) => p.evaluate(() => [...document.querySelectorAll(".agent")].map((e) => e.innerText.replace(/\s+/g, " ")));

async function ask(who, label) {
  const p = await session(who);
  await p.goto(BASE + "/verify", { waitUntil: "load" });
  await until(p, () => !!document.querySelector("select"), 90_000, "verify form");
  await sleep(2000);
  await p.select("select", TILL);
  await p.evaluate(() => {
    const s = [...document.querySelectorAll("select")][2];
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "0");
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await sleep(2500);
  const block = await p.evaluate(() => document.querySelector(".callout.warn")?.innerText);
  if (block) log("  blocked:", block);
  if (await enabled(p, "^send the request$", 30_000)) {
    await press(p, "^send the request$");
    if (await until(p, () => /\/verify\/\d+/.test(location.pathname), 180_000, "receipt")) {
      state[label] = Number(p.url().match(/verify\/(\d+)/)[1]);
      save();
      await sleep(5000);
      log(`  request #${state[label]}`, JSON.stringify(await agentText(p)));
      await shot(p, `${label}-receipt`);
    }
  }
}

if (STAGE === "ask") await ask("verifier", "registered");
if (STAGE === "unregistered") await ask("auditor", "unregistered");

if (STAGE === "inbox" || STAGE === "approve") {
  for (const w of STAGE === "inbox" ? [1440, 375] : [1440]) {
    const p = await session("merchant", w);
    await p.goto(BASE + "/proofs", { waitUntil: "load" });
    await until(p, () => !!document.querySelector("select"), 90_000, "inbox");
    await p.select("select", TILL);
    await until(p, () => !!document.querySelector(".agent"), 90_000, "identity");
    await sleep(6000);
    log(`  inbox at ${w}px`, JSON.stringify((await agentText(p)).slice(0, 4)));
    await shot(p, `inbox-${w}`);
    if (STAGE === "approve") {
      // the card of the request made by the registered verifier
      const card = (id) => [...document.querySelectorAll(".plain.stack")].find((e) => e.querySelector(`a[href="/verify/${id}"]`) && !e.querySelector(".plain.stack"));
      const clicked = await p.evaluate(`(() => { const c = (${card})(${state.registered}); const x = c && [...c.querySelectorAll("button")].find((b) => /^approve$/i.test(b.innerText.trim()) && !b.disabled); x?.click(); return !!x; })()`);
      log("  approve pressed:", clicked);
      if (clicked) {
        log("  approved:", await until(p, `(() => /approved/i.test((${card})(${state.registered})?.innerText ?? ""))()`, 300_000, "approved"));
        await shot(p, "inbox-approved");
      }
    }
  }
}

if (STAGE === "decrypt") {
  for (const w of [1440, 375]) {
    const p = await session("verifier", w);
    await p.goto(`${BASE}/verify/${state.registered}`, { waitUntil: "load" });
    if (await enabled(p, "^unlock$", 90_000)) {
      await press(p, "^unlock$");
      const ok = await until(p, () => /Yes, at or above|No, below/.test(document.querySelector("main").innerText), 180_000, "answer");
      if (ok) log(`  verifier reads at ${w}px:`, await p.evaluate(() => document.querySelector("main").innerText.match(/Yes, at or above|No, below/)[0]));
      await sleep(1500);
      await shot(p, `verifier-answer-${w}`);
    }
    if (state.unregistered) {
      await p.goto(`${BASE}/verify/${state.unregistered}`, { waitUntil: "load" });
      await until(p, () => !!document.querySelector(".agent"), 90_000, "identity");
      await sleep(3000);
      log(`  other request at ${w}px`, JSON.stringify(await agentText(p)));
      await shot(p, `unregistered-receipt-${w}`);
    }
  }
}

async function routeOn(p) {
  await p.click(".qroute-chip");
  await sleep(500);
  await Promise.all([p.waitForNavigation({ waitUntil: "load", timeout: 60_000 }).catch(() => {}), p.click(".qroute-switch input")]);
  await sleep(2000);
  return until(p, () => window.__quietRoute?.status === "routed", 240_000, "route up");
}

if (STAGE === "invoice") {
  const p = await session("merchant");
  await p.goto(BASE + "/merchant", { waitUntil: "load" });
  await until(p, () => !!document.querySelector('input[placeholder="25.00"]'), 90_000, "invoice form");
  await p.select("select", "1");
  await sleep(2500);
  log("  active till:", await p.evaluate(() => document.body.innerText.match(/Till:\s*[^\n]*/)?.[0]));
  await p.type('input[placeholder="25.00"]', "1");
  await press(p, "^create invoice$");
  if (await until(p, () => /\/pay\//.test(document.querySelector('input[aria-label="Pay link"]')?.value ?? ""), 240_000, "pay link")) {
    state.payLink = await p.evaluate(() => document.querySelector('input[aria-label="Pay link"]').value);
    save();
    log("  invoice link:", state.payLink);
  }
}

if (STAGE === "pay") {
  const width = Number(process.env.WIDTH || 1440);
  const p = await session("payer3", width);
  // where the encryption key files were asked for, and whether anything that must be routed went out directly
  const seen = { ownCopy: 0, zamaStorage: 0, rpcOrRelayer: 0 };
  let routed = false;
  p.on("request", (r) => {
    if (!routed) return;
    const u = new URL(r.url());
    if (u.pathname.startsWith("/zama-keys/")) seen.ownCopy++;
    else if (/amazonaws\.com$/.test(u.hostname)) seen.zamaStorage++;
    else if (/publicnode\.com$|bnbchain\.org$|zama\.org$/.test(u.hostname)) seen.rpcOrRelayer++;
  });
  const up = await routeOn(p);
  log("  Quiet Route up:", up, await p.evaluate(() => window.__quietRoute?.status));
  if (up) {
    p.on("console", (m) => m.type() === "error" && log("  console:", m.text().slice(0, 200)));
    // every page load brings up its own tunnel, and a gateway sometimes fails, so the load is tried up to three times
    for (let attempt = 1; attempt <= 3; attempt++) {
      await p.goto(state.payLink, { waitUntil: "load" });
      await until(p, () => ["routed", "failed"].includes(window.__quietRoute?.status), 120_000, "route up on the pay page");
      const status = await p.evaluate(() => window.__quietRoute?.status);
      log(`  pay page, attempt ${attempt}: route ${status}`);
      if (status === "routed") break;
      await shot(p, `pay-route-attempt-${attempt}`);
    }
    routed = true;
    if (await enabled(p, "^pay this invoice$", 240_000)) {
      await shot(p, `pay-ready-${width}`);
      await press(p, "^pay this invoice$");
      const done = await until(p, () => /Done\.|Already paid|Try again/.test(document.querySelector("main").innerText), 600_000, "paid");
      const text = await p.evaluate(() => document.querySelector("main").innerText);
      log("  finished:", done, "| paid:", /Done\.|Already paid/.test(text));
      if (!/Done\.|Already paid/.test(text)) log("  error shown:", await p.evaluate(() => document.querySelector("main .err, main [role=alert]")?.innerText));
      log("  route ledger:", await p.evaluate(() => JSON.stringify({ status: window.__quietRoute?.status, ...(window.__quietRoute?.ledger ?? {}) }).slice(0, 300)));
      log("  browser requests while routed:", JSON.stringify(seen));
      await shot(p, `paid-${width}`);
    } else {
      log("  pay button never enabled:", await p.evaluate(() => JSON.stringify({ route: window.__quietRoute, text: document.querySelector("main").innerText.replace(/\s+/g, " ").slice(0, 700) })));
      await shot(p, `pay-stuck-${width}`);
    }
  }
}

await b.close();
