// Wallet behaviour in a real browser, against a wallet that acts like an extension (scripts/test-wallet.mjs). Nothing is sent on chain.
//   BASE=http://localhost:3311 [ONLY=name,name] node scripts/wallet-test.mjs
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { generatePrivateKey } from "viem/accounts";
import { createTestWallet } from "./test-wallet.mjs";

const BASE = process.env.BASE || "http://localhost:3311";
const BROWSER = process.env.BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--no-first-run"] });
const results = [];

async function scene(name, wallets, fn) {
  if (process.env.ONLY && !process.env.ONLY.split(",").includes(name)) return;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const w of wallets) await w.attach(page);
  const text = () => page.evaluate(() => document.body.innerText);
  const t = {
    page, ctx, errors, text,
    ok: (what, pass, extra = "") => { results.push(pass); console.log(`${pass ? "ok  " : "FAIL"} ${name}: ${what}${pass && !extra ? "" : ` ${extra}`}`); },
    go: (p) => page.goto(BASE + p, { waitUntil: "load", timeout: 60000 }),
    see: (re, ms = 15000) => page.waitForFunction((s, f) => new RegExp(s, f).test(document.body.innerText), { timeout: ms, polling: 100 }, re.source, "i").then(() => true, () => false),
    click: async (re, scope = "body", ms = 15000) => {
      const h = await page.waitForFunction((s, f, sc) => [...document.querySelectorAll(`${sc} button`)].find((b) => !b.disabled && new RegExp(s, f).test(b.innerText)), { timeout: ms, polling: 100 }, re.source, "i", scope);
      await h.asElement().evaluate((b) => b.click());
    },
    until: async (f, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(80); } return false; },
    pill: () => page.evaluate(() => document.querySelector("button.navwallet")?.title ?? null),
  };
  try { await fn(t); if (errors.length) t.ok("no page errors", false, errors.slice(0, 3).join(" | ")); } catch (e) { t.ok("ran to the end", false, `${e.message} || page: ${(await text().catch(() => "")).replace(/\s+/g, " ").slice(200, 700)}`); }
  await ctx.close();
}
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const mk = (o = {}) => createTestWallet({ privateKey: generatePrivateKey(), ...o });

const scenes = [
  ["no-prompts", async () => {
    const w = mk();
    await scene("no-prompts", [w], async (t) => {
      await t.go("/try");
      await sleep(1500);
      t.ok("first visit opens nothing", w.prompts.length === 0);
      await t.click(/Connect wallet/, "main");
      await t.until(() => w.pending);
      await w.approve();
      t.ok("connects after one approval", await t.until(async () => same(await t.pill(), w.address)));
      t.ok("one window, and not a permissions request", w.prompts.join() === "connect", w.prompts.join());
      const rows = [];
      for (const p of ["/", "/try", "/merchant", "/merchant/books", "/merchant/advance", "/lender", "/pay/1/19", "/proofs", "/verify", "/audit", "/tour", "/docs"]) {
        const before = w.prompts.length;
        await t.go(p);
        const pill = await t.until(async () => same(await t.pill(), w.address));
        await page_settle(t);
        const gate = /Connect your wallet|Connect a wallet to/.test(await t.page.evaluate(() => document.querySelector("main").innerText)) && p !== "/docs";
        await t.page.reload({ waitUntil: "load" });
        const again = await t.until(async () => same(await t.pill(), w.address));
        await sleep(700);
        rows.push([p, w.prompts.length - before, pill && again && !gate]);
      }
      console.log("     windows per load:", rows.map(([p, n]) => `${p}=${n}`).join(" "));
      t.ok("ZERO windows on 24 loads", rows.every((r) => r[1] === 0));
      t.ok("navbar and page agree on every load", rows.every((r) => r[2]), rows.filter((r) => !r[2]).map((r) => r[0]).join());
      await t.page.evaluate(() => document.querySelector('a[href="/tour"]').click());
      await t.until(() => t.page.url().endsWith("/tour"));
      await t.page.evaluate(() => document.querySelector('a[href="/try"]').click());
      await t.until(() => t.page.url().endsWith("/try"));
      await sleep(800);
      t.ok("moving inside the site opens nothing", w.prompts.length === 1 && same(await t.pill(), w.address));
    });
  }],
  ["reject", async () => {
    const w = mk();
    await scene("reject", [w], async (t) => {
      await t.go("/merchant");
      await t.click(/Connect wallet/, "main");
      await t.until(() => w.pending);
      t.ok("says to open the wallet while it waits", await t.see(/Open MetaMask and approve the request/));
      await w.reject();
      t.ok("says it was closed", await t.see(/You closed the request in MetaMask\. Nothing was connected/));
      await t.click(/Connect wallet/, "main");
      await t.until(() => w.pending);
      await w.approve();
      t.ok("connects on the next try", await t.until(async () => same(await t.pill(), w.address)));
    });
  }],
  ["pending", async () => {
    const w = mk();
    await scene("pending", [w], async (t) => {
      await t.go("/merchant");
      await t.click(/Connect wallet/, "main");
      await t.until(() => w.pending);
      await t.page.reload({ waitUntil: "load" }); // the window stays open in the wallet, the page has forgotten it
      await t.click(/Connect wallet/, "main");
      t.ok("says a request is waiting", await t.see(/Open MetaMask, a request is waiting\./));
      await w.approve();
      t.ok("connects when the waiting one is approved", await t.until(async () => same(await t.pill(), w.address)));
      t.ok("only one window in all", w.prompts.length === 1);
    });
  }],
  ["locked", async () => {
    const w = mk({ auto: true });
    await scene("locked", [w], async (t) => {
      await t.go("/merchant");
      await t.click(/Connect wallet/, "main");
      await t.until(async () => same(await t.pill(), w.address));
      await w.lock();
      t.ok("locking disconnects page and navbar", (await t.see(/MetaMask is locked or no longer shares/)) && (await t.pill()) === null);
      const n = w.prompts.length;
      await t.page.reload({ waitUntil: "load" });
      t.ok("after a reload: a reason and a real Connect button", (await t.see(/MetaMask is locked or no longer shares/)) && (await t.page.evaluate(() => [...document.querySelectorAll("main button")].some((b) => /Connect wallet/i.test(b.innerText) && !b.disabled))));
      t.ok("no window while locked", w.prompts.length === n);
      await w.unlock();
      t.ok("unlocking connects again by itself", await t.until(async () => same(await t.pill(), w.address)));
      t.ok("still no window", w.prompts.length === n);
    });
  }],
  ["restoring", async () => {
    const w = mk({ auto: true });
    await scene("restoring", [w], async (t) => {
      await t.go("/merchant");
      await t.click(/Connect wallet/, "main");
      await t.until(async () => same(await t.pill(), w.address));
      w.mute = true;
      await t.page.reload({ waitUntil: "load" });
      t.ok("says it is restoring, in the bar and on the page", (await t.see(/Restoring your wallet…/, 4000)) && (await t.page.evaluate(() => /Restoring/.test(document.querySelector(".navconnect")?.innerText) && /Restoring/.test(document.querySelector("main").innerText))));
      t.ok("then a reason and a Connect button", (await t.see(/MetaMask did not answer\. Open it, then connect again/, 15000)) && (await t.page.evaluate(() => !document.querySelector(".navconnect").disabled)));
      w.mute = false;
      await t.click(/^Connect$/, ".navright");
      t.ok("which works", await t.until(async () => same(await t.pill(), w.address)));
    });
  }],
  ["network", async () => {
    const w = mk({ auto: true, chain: 1, networks: [1] });
    await scene("network", [w], async (t) => {
      await t.go("/merchant");
      await t.click(/Connect wallet/, "main");
      t.ok("wrong network is shown", await t.see(/Wrong network/));
      w.auto = false;
      await t.click(/Switch to BNB testnet/, "main");
      t.ok("4902: asks to add the network", await t.until(() => w.pending === "add network"));
      await w.reject();
      t.ok("declining is said, with steps by hand", (await t.see(/You declined the network change in MetaMask/)) && (await t.see(/Chain ID\s+97/)) && (await t.see(/bsc-testnet-rpc\.publicnode\.com/)));
      await t.click(/Switch to BNB testnet/, "main");
      await t.until(() => w.pending);
      await w.approve();
      t.ok("adding moves to the network and the page goes on", (await t.until(async () => !/Wrong network/i.test(await t.text()))) && w.chain === 97);
      await w.setChain(1);
      t.ok("a change in the wallet is noticed", await t.see(/Wrong network/));
      await t.click(/Switch to BNB testnet/, "main");
      await t.until(() => w.pending === "switch");
      await t.page.reload({ waitUntil: "load" });
      await t.click(/Switch to BNB testnet/, "main");
      t.ok("already pending is said", await t.see(/Open MetaMask, a request is waiting\./));
      await w.approve();
      t.ok("approving it clears the warning", await t.until(async () => !/Wrong network/i.test(await t.text())));
      w.silent = true;
      await w.setChain(1);
      await t.page.evaluate(() => window.dispatchEvent(new Event("focus")));
      t.ok("a silent change is noticed on focus", await t.see(/Wrong network/));
      await w.setChain(97);
      t.ok("a silent change back clears it without a click", await t.until(async () => !/Wrong network/i.test(await t.text())));
      await t.page.reload({ waitUntil: "load" });
      let flashed = false;
      const end = Date.now() + 2500;
      while (Date.now() < end) { flashed ||= /Wrong network/i.test(await t.text()); await sleep(40); }
      t.ok("never shown from old state on a load", !flashed);
    });
  }],
  ["add-only", async () => {
    const w = mk({ auto: true, chain: 1, networks: [1], addMoves: false });
    await scene("add-only", [w], async (t) => {
      await t.go("/try");
      await t.click(/Connect wallet/, "main");
      await t.click(/Switch to BNB testnet/, "main");
      t.ok("a wallet that only adds is then asked to switch", await t.until(() => w.chain === 97, 12000), w.prompts.join());
      t.ok("the checklist moves on", await t.see(/step 3 of 7/i));
    });
  }],
  ["two-wallets", async () => {
    const keys = JSON.parse(readFileSync(".demo-wallets.json", "utf8"));
    const mm = mk();
    const rabby = createTestWallet({ privateKey: keys.merchant, name: "Rabby Wallet", rdns: "io.rabby", auto: true });
    await scene("two-wallets", [mm, rabby], async (t) => {
      await t.go("/merchant/books");
      await t.click(/^Connect$/, ".navright");
      t.ok("asks which one", (await t.see(/Which wallet\?/)) && (await t.page.$$eval(".walletrow b", (b) => b.map((x) => x.innerText).sort().join())) === "MetaMask,Rabby Wallet");
      t.ok("asking opens no wallet", mm.prompts.length + rabby.prompts.length === 0);
      await t.click(/Rabby/, ".walletpick");
      t.ok("the chosen one connects", await t.until(async () => same(await t.pill(), rabby.address)));
      const n = rabby.prompts.length;
      for (const p of ["/merchant", "/merchant/books"]) { await t.go(p); await t.until(async () => same(await t.pill(), rabby.address)); }
      t.ok("the choice is remembered, no windows", same(await t.pill(), rabby.address) && rabby.prompts.length === n && mm.prompts.length === 0);
      await mm.setAccount("0x000000000000000000000000000000000000dEaD");
      await mm.setChain(1);
      await sleep(500);
      t.ok("the other wallet's events are ignored", same(await t.pill(), rabby.address) && !/Wrong network/i.test(await t.text()));
      await t.go("/merchant");
      await t.click(/^Unlock$/, "main", 70000);
      t.ok("signing goes to the chosen wallet only", (await t.until(() => rabby.signed.length > 0, 30000)) && mm.signed.length === 0, rabby.signed.join());
    });
  }],
  ["balances", async () => {
    const w = mk({ auto: true });
    await scene("balances", [w], async (t) => {
      let down = false;
      await t.page.setRequestInterception(true);
      t.page.on("request", (r) => (down && /publicnode|bnbchain\.org/.test(new URL(r.url()).host) ? r.abort() : r.continue()));
      await t.go("/try");
      await t.click(/Connect wallet/, "main");
      t.ok("an empty wallet that was read shows the faucet", (await t.see(/Your balance now: 0\.0000 test BNB/, 25000)) && (await t.see(/Open the BNB testnet faucet/)));
      down = true;
      await t.page.reload({ waitUntil: "load" });
      t.ok("a failed read says so", await t.see(/Your balance now: Couldn.t read the chain\.\s+Try again/, 45000));
      const s = await t.text();
      t.ok("and shows neither a zero nor the faucet", !/0\.0000/.test(s) && !/Open the BNB testnet faucet/.test(s));
      down = false;
      await t.click(/Try again/, "main");
      t.ok("Try again reads the real value", await t.see(/Your balance now: 0\.0000 test BNB/, 25000));
      t.ok("steps are said to turn blue", /turns blue/.test(await t.text()) && !/turns green/.test(await t.text()));
      down = true;
      const lies = /No merchants yet|No sales recorded|No invoices yet|Open a till first|No tills exist|could not find this invoice|Nothing sent yet|Nothing has been shared|No one has access|not posted terms|almost out of testnet BNB|\b0 cUSDC/i;
      // each page on its own tab, so the slow failures run side by side
      await Promise.all(["/merchant", "/merchant/books", "/merchant/advance", "/merchant/access", "/lender", "/verify", "/proofs", "/audit", "/pay/1/19"].map(async (path) => {
        const p = await t.ctx.newPage();
        await w.attach(p);
        await p.setRequestInterception(true);
        p.on("request", (r) => (/publicnode|bnbchain\.org/.test(new URL(r.url()).host) ? r.abort() : r.continue()));
        await p.goto(BASE + path, { waitUntil: "load", timeout: 60000 });
        const said = await p.waitForFunction(() => /Couldn.t read the chain/.test(document.querySelector("main").innerText), { timeout: 50000, polling: 250 }).then(() => true, () => false);
        const body = await p.evaluate(() => document.querySelector("main").innerText);
        t.ok(`${path} with the chain down says so and claims nothing`, said && !lies.test(body), body.match(lies)?.[0] ?? (said ? "" : body.replace(/\s+/g, " ").slice(-240)));
        await p.close();
      }));
    });
  }],
  ["old-copy", async () => {
    const w = mk({ auto: true });
    for (const always of [false, true])
      await scene("old-copy", [w], async (t) => {
        let docs = 0;
        await t.page.setRequestInterception(true);
        t.page.on("request", async (r) => {
          if (!r.isNavigationRequest()) return r.continue();
          docs++;
          const res = await fetch(r.url());
          const headers = { "content-type": "text/html; charset=utf-8" };
          if (always || !r.url().includes("_fresh")) headers["content-security-policy"] = "connect-src 'self' data: blob: wss: https://validator.nymtech.net";
          r.respond({ status: 200, headers, body: await res.text() });
        });
        await t.go("/try").catch(() => {});
        if (!always) await t.click(/Connect wallet/, "main");
        else { await t.page.goto(BASE + "/verify/1", { waitUntil: "load" }).catch(() => {}); }
        if (always) {
          t.ok("a copy that stays locked is explained after one try", await t.see(/Your browser is still blocking this page from reading the chain/, 30000));
          const n = docs; await sleep(4000);
          t.ok("and does not loop", docs === n && docs <= 4, `${docs} page loads`);
        } else {
          t.ok("an old locked copy heals itself", await t.see(/Your balance now: 0\.0000 test BNB/, 40000));
          t.ok("the address is clean again", await t.until(() => !t.page.url().includes("_fresh")), t.page.url());
        }
      });
  }],
];
scenes.push(["no-lock", async () => {
  await scene("no-lock", [], async (t) => {
    // a browser that does not apply the lock: with the route on, nothing may be sent at all
    await t.page.evaluateOnNewDocument(() => {
      Object.defineProperty(HTMLMetaElement.prototype, "httpEquiv", { set() {}, get: () => "" });
      localStorage.setItem("qt:route", "1");
    });
    const out = [];
    t.page.on("request", (r) => new URL(r.url()).host !== new URL(BASE).host && /^http/.test(r.url()) && out.push(r.url()));
    await t.go("/verify/1");
    t.ok("route on without its lock: refuses to connect", await t.until(() => t.page.evaluate(() => window.__quietRoute?.status === "failed"), 20000));
    t.ok("and says why", await t.see(/did not apply the lock/));
    await sleep(3000);
    t.ok("and sends nothing", out.length === 0, out.join());
  });
}]);
const page_settle = async () => sleep(900);
// a few at a time: they are independent, and each has its own browser profile
const queue = [...scenes];
await Promise.all(Array.from({ length: 5 }, async () => { for (let s; (s = queue.shift()); ) await s[1](); }));
await browser.close();
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} checks passed`);
process.exit(bad ? 1 : 0);
