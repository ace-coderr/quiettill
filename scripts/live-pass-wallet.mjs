// Live pass with a wallet that behaves like an extension: windows wait for approval and are counted.
//   GAS_GWEI=0.15 STAGE=try|second|route|books|advance|openpay|lender|audit|tour node [--env-file=.env] scripts/live-pass-wallet.mjs
// `try` starts from a wallet with no till ("payer3" in .demo-wallets.json) on another network that does not know BNB testnet.
// The demo tills come from scripts/demo-states.ts: advances are drawn on till 3, till 6 is left alone.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { createTestWallet } from "./test-wallet.mjs";

const BASE = process.env.BASE || "https://quiettill.vercel.app", OUT = process.env.OUT || "reports/live-pass-wallet", STAGE = process.env.STAGE;
const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
mkdirSync(OUT, { recursive: true });
const FILE = `${OUT}/run.json`;
const state = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { base: BASE, txs: {}, windows: {} };
const save = () => writeFileSync(FILE, JSON.stringify(state, null, 2) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const b = await puppeteer.launch({ executablePath: process.env.BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new" });

async function open(who, path, { width = 1440, ...opts } = {}) {
  const wallet = createTestWallet({ privateKey: who === "lender" ? process.env.PRIVATE_KEY : keys[who], auto: true, ...opts, log: (_, to, hash) => { log("  tx", hash); (state.txs[STAGE] ||= []).push(hash); save(); } });
  const page = await (await b.createBrowserContext()).newPage();
  await page.setViewport({ width, height: 900, isMobile: width < 500 });
  page.on("pageerror", (e) => log("  page error:", e.message.slice(0, 200)));
  await wallet.attach(page);
  const t = {
    page, wallet,
    see: (re, ms = 60000) => page.waitForFunction((s) => new RegExp(s, "i").test(document.querySelector("main")?.innerText ?? ""), { timeout: ms, polling: 500 }, re.source).then(() => true, () => (log("  not seen:", re.source), false)),
    click: async (re, ms = 60000) => { const h = await page.waitForFunction((s) => [...document.querySelectorAll("main button, main a.btn")].find((x) => !x.disabled && new RegExp(s, "i").test(x.innerText.trim())), { timeout: ms, polling: 300 }, re.source); await h.asElement().evaluate((x) => x.click()); },
    type: async (sel, v) => { await page.waitForSelector(sel, { timeout: 90000 }); await page.type(sel, v); },
    shot: async (n) => { await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }); log(`  ${n}: overflow ${await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth))}px`); },
    text: () => page.evaluate(() => document.querySelector("main").innerText.replace(/\s+/g, " ")),
    till: async (id) => { await page.waitForSelector("select option", { timeout: 90000 }); await page.select("select", String(id)); await sleep(2500); },
    go: (p) => page.goto(p.startsWith("http") ? p : BASE + p, { waitUntil: "load" }),
    done: () => { const c = wallet.prompts.reduce((o, k) => ((o[k] = (o[k] ?? 0) + 1), o), {}); (state.windows[STAGE] ||= []).push(c); save(); log("  wallet windows (besides signing):", JSON.stringify(c)); },
  };
  await t.go(path);
  return t;
}

if (STAGE === "try") {
  const t = await open("payer3", "/try", { chain: 1, networks: [1] });
  await t.click(/^connect wallet/); await t.see(/step 2 of 7/);
  await t.click(/^switch to BNB/); log("  network added and switched:", await t.see(/step [34] of 7/), "chain", t.wallet.chain);
  // A wallet that already holds locked test dollars is past step 4.
  await t.see(/step [45] of 7/); await t.shot("try-step4");
  if (/step 4 of 7/i.test(await t.text())) { await t.click(/^get test dollars$/); log("  test dollars made and locked:", await t.see(/step 5 of 7/, 200000)); }
  await t.page.reload({ waitUntil: "load" }); log("  step 5 survives a reload:", await t.see(/step 5 of 7/));
  await t.click(/^open my till$/);
  await t.type("main input", "Live Pass Stall"); await t.shot("try-open-till");
  await t.click(/^open (my |a |the )?till|^create/i);
  await t.type('input[placeholder="25.00"]', "2");
  await t.type('input[placeholder="0x…"]', createTestWallet({ privateKey: keys.payer2 }).address);
  await t.click(/^create invoice$/);
  await t.page.waitForFunction(() => /\/pay\//.test(document.querySelector('input[aria-label="Pay link"]')?.value ?? ""), { timeout: 240000 });
  state.link = await t.page.evaluate(() => document.querySelector('input[aria-label="Pay link"]').value); save(); log("  link", state.link);
  await t.go("/try"); log("  checklist at step 7:", await t.see(/step 7 of 7/)); await t.shot("try-step7");
  t.done();
}
if (STAGE === "second") {
  const t = await open("payer2", state.link, { width: 375, chain: 56, networks: [1, 56, 97] });
  await t.click(/^connect wallet/); await t.click(/^switch to BNB/);
  await t.click(/^pay this invoice$/); log("  paid:", await t.see(/Done\./, 300000)); await t.shot("pay-375"); t.done();
}
if (STAGE === "route") {
  const t = await open("payer3", "/try");
  await t.click(/^connect wallet/); await t.see(/step 7 of 7/);
  const flip = async () => { if (!(await t.page.$(".qroute-panel"))) await t.page.click(".qroute-chip"); await sleep(400); await Promise.all([t.page.waitForNavigation({ waitUntil: "load" }), t.page.evaluate(() => (document.querySelector(".qroute-panel input") ?? [...document.querySelectorAll(".qroute-panel button")].find((x) => /turn it off/i.test(x.innerText))).click())]); await sleep(1500); };
  await flip();
  for (let i = 1; i <= 3; i++) {
    const s = await t.page.waitForFunction(() => ["routed", "failed"].includes(window.__quietRoute?.status) && window.__quietRoute.status, { timeout: 100000 }).then((h) => h.jsonValue(), () => "timeout");
    log(`  Quiet Route on, try ${i}:`, s);
    if (s === "routed") break;
    await t.page.reload({ waitUntil: "load" });
  }
  log("  checklist read through the mixnet:", await t.see(/step 7 of 7/, 150000)); await t.shot("try-route-on");
  await flip(); log("  off again, checklist read directly:", await t.see(/step 7 of 7/)); await t.shot("try-route-off"); t.done();
}
if (STAGE === "books") for (const width of [1440, 375]) {
  const t = await open("payer3", "/merchant/books", { width });
  await t.click(/^connect wallet/); await t.click(/^open my books$/, 120000); log(`  books at ${width}px:`, await t.see(/Total, 8 days/, 200000)); await t.shot(`books-${width}`);
  t.done();
}
if (STAGE === "advance") {
  const t = await open("merchant", "/merchant/advance");
  await t.click(/^connect wallet/); await t.till(3);
  await t.click(/^check what I can borrow$/, 120000); await t.see(/You can borrow up to/, 200000);
  await t.click(/^unlock$/, 120000); log("  limit unlocked:", await t.see(/You can borrow up to:\s*[\d,.]+ cUSDC/, 200000)); await t.shot("preview-1440");
  await t.type('input[placeholder="60"]', "20"); await t.click(/^request advance$/);
  log("  advance running:", await t.see(/What you received/, 300000)); await t.shot("draw-1440"); t.done();
  const m = await open("merchant", "/merchant/advance", { width: 375 });
  await m.click(/^connect wallet/);
  for (const id of [2, 3, 4, 5, 1]) { await m.till(id); await sleep(2500); const s = await m.text(); log(`  till ${id}:`, s.match(/nothing else ([A-Za-z ]{4,40}?)(?= Debt| This| 1\.| Next| Your| See|$)/i)?.[1] ?? s.slice(0, 160)); if (id === 5) await m.shot("advance-till5-375"); }
  m.done();
}
if (STAGE === "openpay") {
  const m = await open("merchant", "/merchant", { width: 375 });
  await m.click(/^connect wallet/); await m.till(3);
  log("  open-invoice warning:", await m.see(/Anyone can pay this, and someone determined could work out the amount/)); await m.shot("merchant-warning-375");
  await m.type('input[placeholder="25.00"]', "30"); await m.click(/^create invoice$/);
  await m.page.waitForFunction(() => /#amount=/.test(document.querySelector('input[aria-label="Pay link"]')?.value ?? ""), { timeout: 240000 });
  state.openLink = await m.page.evaluate(() => document.querySelector('input[aria-label="Pay link"]').value); save(); log("  open link", state.openLink); m.done();
  const t = await open("payer3", state.openLink, { width: 375 });
  await t.click(/^connect wallet/); await t.see(/this invoice is open/); await t.shot("pay-open-before-375");
  await t.click(/^pay this invoice$/); log("  open invoice paid:", await t.see(/Done\./, 300000)); await t.shot("pay-open-375"); t.done();
  const a = await open("merchant", "/merchant/advance");
  await a.click(/^connect wallet/); await a.till(3); log("  holdback listed:", await a.see(/Repaid from your sales[\s\S]{0,40}Block \d+/, 120000));
  await a.click(/^unlock$/, 120000); await sleep(4000); await a.shot("holdback-1440"); a.done();
}
if (STAGE === "lender") {
  const s = await open("lender", "/lender");
  await s.click(/^connect wallet/); await s.click(/^pay out now$/, 400000); log("  settled:", await s.see(/Next payout in \d+s/, 200000)); s.done();
  for (const width of [1440, 375]) {
    const t = await open("lender", "/lender", { width });
    await t.click(/^connect wallet/); await t.click(/^unlock$/, 120000); await sleep(12000); log(`  lender unlocks at ${width}px:`, await t.see(/[\d,.]+ cUSDC/, 200000)); await t.shot(`lender-${width}`); t.done();
  }
}
if (STAGE === "audit") {
  const m = await open("merchant", "/merchant/access");
  const idle = () => m.page.waitForFunction(() => ![...document.querySelectorAll("main button")].some((x) => /removing|confirm|working/i.test(x.innerText)), { timeout: 250000 }).catch(() => {});
  await m.click(/^connect wallet/); await m.type("input.mono", createTestWallet({ privateKey: keys.auditor }).address);
  await m.page.select("select", "1"); await m.click(/^give 1 day/); log("  access given:", await m.see(/Who has access now[\s\S]*left/, 250000)); await sleep(3000); await idle(); await m.shot("access");
  await sleep(20000);
  for (const width of [1440, 375]) {
    const t = await open("auditor", "/audit", { width });
    await t.click(/^connect wallet/); await t.see(/Which till/); await t.till(5); await t.click(/^unlock the books$/, 120000); log(`  auditor reads at ${width}px:`, await t.see(/Download CSV/, 240000)); await t.shot(`audit-${width}`); t.done();
  }
  await m.click(/^take access back$/); await sleep(3000); await idle(); log("  access taken back:", await m.see(/No one has access|Access ended|Nobody/, 250000)); await m.shot("access-ended"); m.done();
  await sleep(20000);
  const after = await open("auditor", "/audit");
  await after.click(/^connect wallet/); await sleep(20000); const s = await after.text(); log("  auditor after revoke:", s.match(/Access ended[^.]*\.|No one has given[^.]*\.|no tills?[^.]*\./i)?.[0] ?? s.slice(0, 260)); await after.shot("audit-after-revoke"); after.done();
}
if (STAGE === "tour") for (const width of [1440, 375]) {
  for (const path of ["/tour", "/trust", "/docs", "/"]) {
    const t = await open("payer1", path, { width });
    await sleep(2500);
    await t.page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } });
    await sleep(path === "/tour" ? 8000 : 1500);
    if (path === "/tour") {
      // Walk every step and read its line: confirmed current on the chain, replaced since, or written by a payment.
      await t.click(/^start the tour$/);
      const seen = {};
      for (let n = 0; n < 40; n++) {
        await sleep(700);
        await t.page.waitForFunction(() => !/Checking the chain/.test(document.querySelector("main").innerText), { timeout: 30000 }).catch(() => {});
        const main = await t.text();
        const line = /holds for this till right now/i.test(main) ? "live" : /later payment has replaced/i.test(main) ? "older" : /written by the payment/i.test(main) ? "from a payment" : "unread";
        seen[line] = (seen[line] || 0) + 1;
        if (await t.page.evaluate(() => [...document.querySelectorAll("main button")].some((x) => /^finish$/i.test(x.innerText.trim())))) break;
        await t.click(/^next$/);
      }
      log("  tour steps:", JSON.stringify(seen));
    }
    await t.shot(`${path === "/" ? "home" : path.slice(1)}-${width}`); t.done();
    await t.page.browserContext().close();
  }
}
await b.close();
