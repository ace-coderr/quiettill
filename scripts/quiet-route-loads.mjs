// Loads the site fresh N times with Quiet Route on and records how many loads reached a working route, and how long it took.
// Each load is a new browser context: nothing is kept from the one before. Automatic reloads inside a load are part of it.
//   BASE=https://quiettill.vercel.app N=12 PARALLEL=2 LABEL=before node scripts/quiet-route-loads.mjs
// Writes reports/quiet-route-loads-<LABEL>.json. Nothing is sent on chain.
import { writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = process.env.BASE || "https://quiettill.vercel.app";
const N = Number(process.env.N || 12);
const PARALLEL = Number(process.env.PARALLEL || 2);
const LABEL = process.env.LABEL || "run";
const LIMIT = Number(process.env.LIMIT_MS || 300_000);
const OUT = `reports/quiet-route-loads-${LABEL}.json`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const open = () => puppeteer.launch({ executablePath: process.env.BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new" });
let browser = await open();
const loads = [];

async function load(n) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem("qt:route", "1"));
  const log = [];
  let documents = 0;
  page.on("console", (m) => m.text().startsWith("quiet route:") && log.push(m.text().slice(13, 200)));
  page.on("framenavigated", (f) => f === page.mainFrame() && documents++);
  const t0 = Date.now();
  await page.goto(BASE + "/docs", { waitUntil: "domcontentloaded" });
  let result = "no answer in time";
  let error;
  let tries = 1;
  while (Date.now() - t0 < LIMIT) {
    await sleep(500);
    const s = await page
      .evaluate(() => ({ status: window.__quietRoute?.status, attempt: window.__quietRoute?.attempt, gaveUp: window.__quietRoute?.gaveUp, details: document.querySelector(".qroute-details p")?.textContent }))
      .catch(() => null); // the page is reloading
    if (!s) continue;
    if (s.attempt) tries = Math.max(tries, s.attempt);
    if (s.status === "routed") {
      result = "routed";
      break;
    }
    // Before the change a failure is final at once; after it, only once the page has stopped switching exits.
    if (s.status === "failed" && s.gaveUp !== false) {
      result = "failed";
      error = s.details?.slice(0, 200);
      break;
    }
  }
  const row = { n, result, seconds: Math.round((Date.now() - t0) / 100) / 10, tries, documents, error, log };
  loads.push(row);
  console.log(`load ${n}: ${result} in ${row.seconds} s, try ${tries}${error ? ` (${error})` : ""}`);
  save();
  await context.close().catch(() => {});
}

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
}

function summary() {
  const routed = loads.filter((l) => l.result === "routed").map((l) => l.seconds);
  return { loads: loads.length, routed: routed.length, medianSecondsToRoute: median(routed), slowestRoutedSeconds: routed.length ? Math.max(...routed) : null, medianSecondsAllLoads: median(loads.map((l) => l.seconds)) };
}

function save() {
  writeFileSync(OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), parallel: PARALLEL, summary: summary(), loads: [...loads].sort((a, b) => a.n - b.n) }, null, 2) + "\n");
}

let next = 1;
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    while (next <= N) {
      const n = next++;
      // A load the test browser itself lost (it crashed, or the machine slept) says nothing about the mixnet: do it again.
      for (let i = 0; i < 2; i++) {
        try {
          await load(n);
          break;
        } catch (e) {
          console.log(`load ${n}: the test browser failed (${String(e.message).slice(0, 80)})`);
          if (!browser.connected) browser = await open();
        }
      }
    }
  }),
);
console.log(JSON.stringify(summary()));
await browser.close();
