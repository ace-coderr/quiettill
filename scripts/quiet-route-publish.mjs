// Copies the numbers of reports/quiet-route.json that the Privacy page shows into the app (masked address stays masked).
import { readFileSync, writeFileSync } from "node:fs";
const r = JSON.parse(readFileSync("reports/quiet-route.json", "utf8"));
const flow = (key, title) => {
  const a = r.results[`${key}:mixnet`];
  const b = r.results[`${key}:direct`];
  const pick = (x) => ({ p50Ms: x.p50Ms ?? null, p95Ms: x.p95Ms ?? null, ok: x.ok, runs: x.runs, endpointSawIp: x.endpointSawIp });
  return { key, title, mixnet: { ...pick(a), routed: a.requestsRouted, exception: a.requestsException ?? 0, bypass: a.requestsNotRouted }, direct: pick(b) };
};
const out = {
  generatedAt: r.generatedAt,
  tunnelSetupMs: r.tunnelSetupMs,
  bypassCheck: r.bypassCheck.result,
  ipMasking: "Our own address is masked (first two parts only). Mixnet exit addresses belong to Nym and are shown in full.",
  flows: [flow("books", "Read the books and the logs"), flow("decrypt", "Unlock a ProofDesk answer through the relayer"), flow("mcp", "MCP server: create a pay link and broadcast it"), flow("identity", "Look up an agent identity (ERC-8004)"), flow("register", "MCP server: register an agent identity, up to the broadcast")],
};
writeFileSync("app/src/lib/route-report.json", JSON.stringify(out, null, 2) + "\n");
console.log("wrote app/src/lib/route-report.json");
