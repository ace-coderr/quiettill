// Lighthouse mobile, 3 runs per page, median score and TBT. node scripts/lh-set.mjs <baseUrl> <tag>
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const [, , base, tag] = process.argv;
const PAGES = process.env.PAGES ? process.env.PAGES.split(",") : ["/", "/tour", "/docs", "/pay/1/19#amount=1", "/merchant/books"];
const RUNS = +(process.env.RUNS || 3);
process.env.CHROME_PATH ||= "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
mkdirSync("reports/lh", { recursive: true });
const out = {};
for (const path of PAGES) {
  const rows = [];
  for (let i = 0; i < RUNS; i++) {
    const f = `reports/lh/_run.json`;
    try {
      execFileSync("npx", ["--yes", "lighthouse", base + path, "--form-factor=mobile", "--screenEmulation.mobile", "--only-categories=performance", "--output=json", `--output-path=${f}`, "--chrome-flags=--headless=new --no-sandbox", "--quiet"], { stdio: "ignore", shell: true, timeout: 240000 });
      const r = JSON.parse(readFileSync(f, "utf8"));
      rows.push({ score: Math.round(r.categories.performance.score * 100), tbt: Math.round(r.audits["total-blocking-time"].numericValue), lcp: Math.round(r.audits["largest-contentful-paint"].numericValue), cls: +r.audits["cumulative-layout-shift"].numericValue.toFixed(3), js: Math.round(r.audits["total-byte-weight"].numericValue / 1024) });
    } catch (e) { rows.push({ score: 0, tbt: 0, lcp: 0, cls: 0, js: 0, err: true }); }
  }
  const ok = rows.filter((r) => !r.err);
  out[path] = { runs: rows, median: ok.length ? { score: med(ok.map((r) => r.score)), tbt: med(ok.map((r) => r.tbt)), lcp: med(ok.map((r) => r.lcp)) } : null };
  console.log(path.padEnd(22), "scores", rows.map((r) => r.score).join("/"), "| median", out[path].median?.score, "TBT", out[path].median?.tbt + "ms", "LCP", out[path].median?.lcp + "ms");
}
writeFileSync(`reports/lh/${tag}.json`, JSON.stringify({ base, when: new Date().toISOString(), pages: out }, null, 2));
