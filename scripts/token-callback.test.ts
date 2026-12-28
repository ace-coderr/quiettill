// The deploy script's token check against local mocks: the real ERC-7984 of the installed version (ebool callback) and a
// stand-in with the newer selector callback. Runs on a throwaway anvil node, so nothing leaves this machine.
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { createPublicClient, createWalletClient, getAddress, http, parseEther, toHex, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { artifact } from "./lib.js";
import { requireEboolCallback } from "./token-callback.js";

const PORT = 8599;
const RPC = `http://127.0.0.1:${PORT}`;
const key = generatePrivateKey();
const account = privateKeyToAccount(key);
const client = createPublicClient({ chain: foundry, transport: http(RPC) });
const wallet = createWalletClient({ account, chain: foundry, transport: http(RPC) });
let node: ChildProcess;
let dir: string;
let ebool: Address;
let selector: Address;

const rpc = (method: string, params: unknown[]) => client.request({ method: method as never, params: params as never });

async function deploy(name: string): Promise<Address> {
  const { abi, bytecode } = artifact(name);
  const hash = await wallet.deployContract({ abi, bytecode, args: [] });
  return getAddress((await client.waitForTransactionReceipt({ hash })).contractAddress!);
}

/** An EIP-1967 proxy, as far as the check can tell: some code, and the implementation slot set. */
async function proxyTo(impl: Address, at: Address): Promise<Address> {
  await rpc("anvil_setCode", [at, "0x00"]);
  await rpc("anvil_setStorageAt", [at, "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc", toHex(BigInt(impl), { size: 32 })]);
  return at;
}

/** The deploy script itself, dry run, with a config that names `token`. */
function dryRun(token: Address) {
  const file = join(dir, `${token}.json`);
  writeFileSync(
    file,
    JSON.stringify({ name: "local", chainId: foundry.id, rpcEnv: "LOCAL_RPC", token, admin: account.address, lender: account.address, requireContractAdmin: false, periodSeconds: 86400, perPayerCap: "100000000", settlementWindowSeconds: 300, proofEpochSeconds: 86400, proofMaxPerEpoch: 3, proofTtlSeconds: 172800 }),
  );
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/deploy-network.ts", file], { encoding: "utf8", env: { ...process.env, LOCAL_RPC: RPC, DEPLOYER_KEY: key } });
  return { code: r.status, out: r.stdout + r.stderr };
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "token-check-"));
  node = spawn("anvil", ["--port", String(PORT), "--silent"], { stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    if (await client.getChainId().then(() => true, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await rpc("anvil_setBalance", [account.address, toHex(parseEther("10"))]);
  ebool = await deploy("TestToken");
  selector = await deploy("SelectorCallbackToken");
});

after(() => {
  node.kill();
  rmSync(dir, { recursive: true, force: true });
});

test("a token with the ebool callback passes, also behind a proxy", async () => {
  assert.equal(await requireEboolCallback(client, ebool), ebool);
  const proxy = await proxyTo(ebool, "0x000000000000000000000000000000000000e001");
  assert.equal(await requireEboolCallback(client, proxy), ebool);
});

test("a token with the selector callback is refused, also behind a proxy", async () => {
  await assert.rejects(requireEboolCallback(client, selector), /could not confirm that it uses the ebool transfer callback/);
  const proxy = await proxyTo(selector, "0x000000000000000000000000000000000000e002");
  await assert.rejects(requireEboolCallback(client, proxy), /could not confirm/);
});

test("deploy-network.ts goes on with the ebool token and stops with a clear message otherwise", () => {
  const good = dryRun(ebool);
  assert.equal(good.code, 0, good.out);
  assert.match(good.out, /DRY RUN/);
  const bad = dryRun(selector);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /could not confirm that it uses the ebool transfer callback/);
  assert.match(bad.out, /Nothing was sent/);
  assert.doesNotMatch(bad.out, /DRY RUN/);
});
