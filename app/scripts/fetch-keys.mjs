// Puts a copy of Zama's two public encryption key files in public/zama-keys, so that with Quiet Route on the browser gets
// them from this site instead of from Zama's storage. Runs before every build.
//
// The build fails, with the reason, when the copy would be out of date or wrong:
//   - the relayer now lists other files than src/lib/key-files.json pins, or
//   - a downloaded file does not have the pinned SHA-256.
// After Zama rotates its key: npm run keys:update, then review and commit src/lib/key-files.json.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = process.env.KEY_MANIFEST || path.join(app, "src", "lib", "key-files.json");
const publicDir = process.env.KEY_PUBLIC_DIR || path.join(app, "public");

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The two files the relayer currently tells clients to use. */
export function listed(listing) {
  const r = listing?.response;
  const files = [
    { name: "publicKey", url: r?.fheKeyInfo?.[0]?.fhePublicKey?.urls?.[0] },
    { name: "crs2048", url: r?.crs?.["2048"]?.urls?.[0] },
  ];
  if (files.some((f) => typeof f.url !== "string" || !f.url.startsWith("https://"))) throw new Error("the relayer's key list is not in the expected shape");
  return files;
}

/** Names of the files the relayer lists that the manifest does not pin. Empty when the copy is current. */
export function outOfDate(manifest, listing) {
  return listed(listing)
    .filter((f) => manifest.files.find((m) => m.name === f.name)?.url !== f.url)
    .map((f) => f.name);
}

async function get(url) {
  let last;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(`answered ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      last = e;
      await new Promise((done) => setTimeout(done, attempt * 2000));
    }
  }
  throw new Error(`could not download ${url}: ${last.message}`);
}

async function write(file, bytes) {
  const target = path.join(publicDir, file.path);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

async function main() {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const listing = JSON.parse(String(await get(manifest.listing)));

  if (process.argv.includes("--update")) {
    manifest.files = [];
    for (const f of listed(listing)) {
      const bytes = await get(f.url);
      const hash = sha256(bytes);
      const file = { name: f.name, url: f.url, path: `/zama-keys/${f.name}-${hash.slice(0, 16)}.bin`, bytes: bytes.length, sha256: hash };
      manifest.files.push(file);
      await write(file, bytes);
    }
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log("key files: manifest updated; review and commit src/lib/key-files.json");
    return;
  }

  const stale = outOfDate(manifest, listing);
  if (stale.length) throw new Error(`OUT OF DATE. Zama now lists a different ${stale.join(" and ")} than src/lib/key-files.json pins. Run "npm run keys:update", check the change and commit it.`);

  for (const file of manifest.files) {
    const have = await readFile(path.join(publicDir, file.path)).catch(() => null);
    if (have && sha256(have) === file.sha256) continue;
    const bytes = await get(file.url);
    if (sha256(bytes) !== file.sha256) throw new Error(`HASH MISMATCH for ${file.name}: the official file is not the one pinned (${bytes.length} bytes, sha256 ${sha256(bytes).slice(0, 16)}…). Not copied.`);
    await write(file, bytes);
  }
  console.log(`key files: current, ${manifest.files.length} copied to public/zama-keys and checked against their SHA-256`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`key files: ${e.message}`);
    process.exit(1);
  });
}
