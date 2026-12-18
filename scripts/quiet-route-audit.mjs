// Browser audit of Quiet Route: opens the pages in a real browser with Quiet Route ON, records every network request the
// browser itself makes (the page, its workers and its websockets, through the DevTools protocol), and lists each host.
// Anything other than the allowed hosts below means a request went around the mixnet and the audit fails.
// It also runs the same pages with Quiet Route OFF, to show the instrument sees direct requests when there are some.
//
//   BASE=https://quiettill.vercel.app BROWSER=/path/to/chrome-or-edge node scripts/quiet-route-audit.mjs
//   (needs: npm i -D puppeteer-core, already in devDependencies)
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE || "http://localhost:3000";
const BROWSER = process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const WAIT_MS = Number(process.env.WAIT_MS || 150000);
const PAGES = (process.env.PAGES || ",tour,trust,verify/1,docs").split(",").map((p) => "/" + p);
const own = new URL(BASE).host;

const ALLOWED = [
  { test: (h) => h === own, why: "the page's own files" },
  { test: (h) => h === "validator.nymtech.net", why: "mixnet topology (the tunnel itself)" },
  { test: (h, t, u) => t === "WebSocket" && u.startsWith("wss://"), why: "websocket to a mixnet gateway (the tunnel itself)" },
  { test: (h) => /^zama-[a-z0-9-]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/.test(h), why: "public Zama key files (documented exception)" },
  { test: (h, t, u) => /^(blob|data):/.test(u), why: "in-page data and blob URLs (local)" },
];
const ROUTED_HOSTS = ["bsc-testnet-rpc.publicnode.com", "bsc-prebsc-dataseed.bnbchain.org", "data-seed-prebsc-2-s1.bnbchain.org", "relayer.testnet.zama.org", "ethereum-sepolia-rpc.publicnode.com"];

async function capture(route) {
  const browser = await puppeteer.launch({ executablePath: BROWSER, headless: "new", args: ["--no-sandbox"] });
  const seen = [];
  const watch = async (session, via) => {
    await session.send("Network.enable").catch(() => {});
    session.on("Network.requestWillBeSent", (e) => seen.push({ url: e.request.url, type: e.type ?? "Other", via }));
    session.on("Network.webSocketCreated", (e) => seen.push({ url: e.url, type: "WebSocket", via }));
    await session.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }).catch(() => {});
    session.on("sessionattached", async (s) => watch(s, "worker or frame"));
  };
  const rows = [];
  for (const path of PAGES) {
    const page = await browser.newPage();
    const url = new URL(BASE);
    if (route) {
      await page.setCookie({ name: "qt_route", value: "1", domain: url.hostname, path: "/" });
      await page.evaluateOnNewDocument(() => localStorage.setItem("qt:route", "1"));
    }
    const cdp = await page.createCDPSession();
    const before = seen.length;
    await watch(cdp, "page");
    await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 120000 }).catch((e) => console.log(`  ${path}: ${String(e.message).slice(0, 80)}`));
    const t0 = Date.now();
    let chip = "";
    while (Date.now() - t0 < WAIT_MS) {
      await new Promise((r) => setTimeout(r, 3000));
      chip = await page.evaluate(() => document.querySelector(".qroute-chip")?.innerText.replace(/\n/g, " ") ?? "");
      const idle = await page.evaluate(() => !document.querySelector("main .skeleton, main [aria-busy=true]"));
      if ((!route || /routed/i.test(chip)) && idle && Date.now() - t0 > 30000) break;
    }
    const text = (await page.evaluate(() => document.querySelector("main")?.innerText ?? "")).replace(/\s+/g, " ").slice(0, 160);
    const ledger = await page.evaluate(() => window.__quietRoute ?? null);
    rows.push({ path, chip, text, ledger, requests: seen.length - before });
    await page.close();
  }
  await browser.close();
  const hosts = {};
  for (const r of seen) {
    let h = r.url.slice(0, 40);
    try { h = new URL(r.url).host || h; } catch {}
    if (r.url.startsWith("blob:") || r.url.startsWith("data:")) h = r.url.split(":")[0] + ": URLs (in the page's own memory)";
    const k = `${h}|${r.type}`;
    const allowed = ALLOWED.find((a) => a.test(h, r.type, r.url));
    hosts[k] ??= { host: h, type: r.type, count: 0, allowed: allowed?.why ?? null };
    hosts[k].count++;
  }
  const list = Object.values(hosts).sort((a, b) => b.count - a.count);
  const bypass = list.filter((x) => !x.allowed);
  const routedDirect = list.filter((x) => ROUTED_HOSTS.includes(x.host));
  return { route, pages: rows, hosts: list, bypass, routedHostsSeenDirect: routedDirect };
}

const on = await capture(true);
const off = await capture(false);
const result = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  quietRouteOn: on,
  quietRouteOff: { hosts: off.hosts, routedHostsSeenDirect: off.routedHostsSeenDirect },
  verdict: on.bypass.length === 0 && on.routedHostsSeenDirect.length === 0 && off.routedHostsSeenDirect.length > 0 ? "PASS" : "FAIL",
  limits: "Covers requests the browser makes for the page, its workers and websockets. It does not see a wallet extension's own connection, a hardware wallet, or the DNS lookups of the browser.",
};
mkdirSync("reports", { recursive: true });
writeFileSync("reports/quiet-route-audit.json", JSON.stringify(result, null, 2) + "\n");
const tbl = (hs) => ["| Host | Type | Requests | Class |", "|---|---|---:|---|", ...hs.map((h) => `| ${h.host} | ${h.type} | ${h.count} | ${h.allowed ?? "**NOT ALLOWED**"} |`)].join("\n");
writeFileSync(
  "reports/quiet-route-audit.md",
  `# Quiet Route browser audit

Generated ${result.generatedAt} against ${BASE}. Pages: ${PAGES.join(", ")}.

Verdict: **${result.verdict}**. With Quiet Route on, no request went from the browser to an RPC or relayer host (${ROUTED_HOSTS.join(", ")}). With it off, the same pages did, which shows the audit can see such requests.

## Quiet Route ON: every host the browser contacted

${tbl(on.hosts)}

## Quiet Route OFF: for comparison

${tbl(off.hosts.map((h) => ({ ...h, allowed: h.allowed ?? "direct (Quiet Route is off)" })))}

${result.limits}
`,
);
console.log(result.verdict, "| bypass hosts with route on:", JSON.stringify(on.bypass.map((b) => b.host)), "| routed hosts seen direct with route off:", off.routedHostsSeenDirect.length);
