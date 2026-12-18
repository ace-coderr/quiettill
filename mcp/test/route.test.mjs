import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the routing rules in the MCP server are the same file as the app's", () => {
  const a = readFileSync(new URL("../src/route-core.ts", import.meta.url), "utf8");
  const b = readFileSync(new URL("../../app/src/lib/route-core.ts", import.meta.url), "utf8");
  assert.equal(a, b, "mcp/src/route-core.ts must be a copy of app/src/lib/route-core.ts");
});

test("with QUIET_ROUTE off the server reports it is off and starts nothing", async () => {
  delete process.env.QUIET_ROUTE;
  const m = await import("../dist/route.js");
  assert.equal(m.QUIET, false);
  const r = m.routeReport();
  assert.equal(r.status, "off");
  assert.match(r.bypassCheck, /not running/);
});
