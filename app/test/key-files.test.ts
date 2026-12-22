import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRouter, type Fetch } from "../src/lib/route-core";
import manifest from "../src/lib/key-files.json";

const KEY = manifest.files[0]!.url;

function router(on: boolean, mirror: (url: string) => string | null) {
  const asked: string[] = [];
  const nativeFetch: Fetch = async (input) => (asked.push(String(input)), new Response("ok"));
  const mixed: string[] = [];
  const r = createRouter({ isOn: () => on, nativeFetch, getMix: async () => async (input) => (mixed.push(String(input)), new Response("ok")), origin: "https://quiettill.vercel.app", mirror });
  return { r, asked, mixed };
}

test("Quiet Route on: the key file is asked of this site, never of Zama", async () => {
  const { r, asked, mixed } = router(true, () => "https://quiettill.vercel.app/zama-keys/a.bin");
  await r.routedFetch(KEY);
  assert.deepEqual([asked, mixed], [["https://quiettill.vercel.app/zama-keys/a.bin"], []]);
  assert.equal(Object.values(r.ledger.hosts).reduce((n, h) => n + h.exception, 0), 0);
});

test("Quiet Route on, Zama rotated its key: it fails with the reason and sends nothing", async () => {
  const { r, asked, mixed } = router(true, () => null);
  await assert.rejects(r.routedFetch(KEY.replace(/3$/, "9")), /out of date\. Nothing was sent/);
  assert.deepEqual([asked, mixed], [[], []]);
});

test("Quiet Route off: the request is left alone", async () => {
  const { r, asked } = router(false, () => "https://quiettill.vercel.app/zama-keys/a.bin");
  await r.routedFetch(KEY);
  assert.deepEqual(asked, [KEY]);
});

/** Runs the build step against a local stand-in for the relayer and Zama's storage. */
async function build(change: (m: typeof manifest, listing: { a: string; b: string }) => void) {
  const bodies: Record<string, string> = { "/pk": "public-key", "/crs": "reference-string" };
  const listing = { a: "/pk", b: "/crs" };
  let base = "";
  const server = http.createServer((req, res) => {
    if (req.url === "/keyurl") return res.end(JSON.stringify({ response: { fheKeyInfo: [{ fhePublicKey: { urls: [`https://keys.invalid${listing.a}`] } }], crs: { 2048: { urls: [`https://keys.invalid${listing.b}`] } } } }));
    res.end(bodies[req.url!]);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const m = { listing: `${base}/keyurl`, files: [["publicKey", "/pk"], ["crs2048", "/crs"]].map(([name, p]) => ({ name: name!, url: `https://keys.invalid${p}`, path: `/zama-keys/${name}.bin`, bytes: bodies[p!]!.length, sha256: hash(bodies[p!]!) })) };
  change(m, listing);
  const dir = await mkdtemp(path.join(tmpdir(), "qt-keys-"));
  await writeFile(path.join(dir, "m.json"), JSON.stringify(m));
  // The stand-in storage is plain http on this machine: a preload points the pretend https host at it.
  await writeFile(path.join(dir, "redirect.mjs"), `const real = globalThis.fetch; globalThis.fetch = (u, i) => real(String(u).replace("https://keys.invalid", ${JSON.stringify(base)}), i);\n`);
  const run = await new Promise<{ code: number; out: string }>((done) =>
    execFile(process.execPath, ["--import", `file://${path.join(dir, "redirect.mjs").replace(/\\/g, "/").replace(/^([A-Za-z]:)/, "/$1")}`, "app/scripts/fetch-keys.mjs"], { env: { ...process.env, KEY_MANIFEST: path.join(dir, "m.json"), KEY_PUBLIC_DIR: dir } }, (error, stdout, stderr) => done({ code: error ? Number(error.code ?? 1) : 0, out: stdout + stderr })),
  );
  server.close();
  return { ...run, dir };
}

test("build step: current files are copied", async () => {
  const r = await build(() => {});
  assert.equal(r.code, 0, r.out);
  assert.equal(await readFile(path.join(r.dir, "zama-keys", "publicKey.bin"), "utf8"), "public-key");
});

test("build step: fails clearly when Zama lists a different key", async () => {
  const r = await build((_m, listing) => (listing.a = "/pk-new"));
  assert.equal(r.code, 1);
  assert.match(r.out, /OUT OF DATE.*publicKey.*keys:update/s);
});

test("build step: fails clearly when a file does not match its pinned hash", async () => {
  const r = await build((m) => (m.files[1]!.sha256 = "0".repeat(64)));
  assert.equal(r.code, 1);
  assert.match(r.out, /HASH MISMATCH for crs2048/);
});
