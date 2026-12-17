/**
 * Phase 0: real, end-to-end run of the Zama FHE stack on BNB Smart Chain testnet (chain id 97).
 *
 *   a. check tBNB + USDCMock balances, mint USDCMock if short (public mint on the mock token)
 *   b. shield USDCMock -> cUSDCMock
 *   c. confidentialTransferAndCall of an encrypted amount into TillProbe
 *   d. user-decrypt (i) the cUSDCMock balance, (ii) the amount TillProbe stored for this account
 *
 * Everything goes through the live relayer / coprocessor / KMS. Nothing is mocked.
 * Run: npm run phase0   (needs .env with PRIVATE_KEY and BSC_TESTNET_RPC)
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, formatEther, formatUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet, type FheChain } from "@zama-fhe/sdk/chains";

// Addresses from https://docs.zama.org/protocol/addresses/testnet/apps (BSC Testnet section).
const USDC_MOCK: Address = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const CUSDC_MOCK: Address = "0xbD875FBC6048461f703691793049Da082CeF9e78";

const DECIMALS = 6;
const SHIELD_AMOUNT = 10n * 10n ** 6n; // 10 USDCMock
const TRANSFER_AMOUNT = 2_500_000n; // 2.5 cUSDCMock into TillProbe
const MINT_TARGET = 100n * 10n ** 6n; // mint up to 100 USDCMock when short

const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function mint(address to, uint256 amount)",
]);
const probeAbi = parseAbi([
  "function owner() view returns (address)",
  "function token() view returns (address)",
  "function receivedOf(address sender) view returns (bytes32)",
  "function total() view returns (bytes32)",
]);

const ZERO_HANDLE: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}

function loadProbeAddress(): Address {
  if (process.env.TILL_PROBE_ADDRESS) return process.env.TILL_PROBE_ADDRESS as Address;
  const file = "deployments/bscTestnet.json";
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")).TillProbe as Address;
  throw new Error("TillProbe address unknown: set TILL_PROBE_ADDRESS or create deployments/bscTestnet.json");
}

function describeError(e: unknown): string {
  const err = e as { name?: string; code?: string; message?: string; cause?: unknown };
  const parts = [`${err?.name ?? "Error"}${err?.code ? ` [${err.code}]` : ""}: ${err?.message ?? String(e)}`];
  if (err?.cause) parts.push(`  caused by: ${describeError(err.cause)}`);
  return parts.join("\n");
}

async function step<T>(label: string, fn: () => Promise<T>): Promise<T> {
  console.log(`\n=== ${label}`);
  try {
    return await fn();
  } catch (e) {
    console.error(`!! FAILED at "${label}"\n${describeError(e)}`);
    throw e;
  }
}

async function main() {
  const rpc = need("BSC_TESTNET_RPC");
  const account = privateKeyToAccount(need("PRIVATE_KEY") as Hex);
  const PROBE = loadProbeAddress();

  const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(rpc) });
  // Some public BSC testnet RPCs report a 1 wei fee estimate, which validators never include (tx sits pending).
  // Pin a fee at 1 gwei (10x the network minimum of 0.1 gwei; cost is negligible).
  const chain = {
    ...viemBscTestnet,
    fees: { estimateFeesPerGas: async () => ({ maxFeePerGas: 1_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n }) },
  };
  const walletClient = createWalletClient({ account, chain, transport: http(rpc) });

  const chainId = await publicClient.getChainId();
  if (chainId !== 97) throw new Error(`BSC_TESTNET_RPC points at chain ${chainId}, expected 97`);

  // Use the bscTestnet preset as-is, but point the SDK's FHE reads at our own RPC.
  const myChain = { ...bscTestnet, network: rpc } as const satisfies FheChain;
  const config = createConfig({
    chains: [myChain],
    publicClient,
    walletClient,
    storage: memoryStorage,
    relayers: { [myChain.id]: node() },
  });
  const sdk = new ZamaSDK(config);

  const run: Record<string, unknown> = {
    chainId,
    account: account.address,
    TillProbe: PROBE,
    cUSDCMock: CUSDC_MOCK,
    USDCMock: USDC_MOCK,
    startedAt: new Date().toISOString(),
  };

  try {
    console.log(`account   ${account.address}`);
    console.log(`TillProbe ${PROBE}`);

    // Sanity: the probe is the contract we think it is.
    const [probeOwner, probeToken] = await Promise.all([
      publicClient.readContract({ address: PROBE, abi: probeAbi, functionName: "owner" }),
      publicClient.readContract({ address: PROBE, abi: probeAbi, functionName: "token" }),
    ]);
    if (probeToken.toLowerCase() !== CUSDC_MOCK.toLowerCase()) throw new Error(`TillProbe.token is ${probeToken}, expected cUSDCMock`);
    console.log(`probe owner ${probeOwner}, token ${probeToken}`);

    // ---- a. balances (+ mint if short)
    await step("a. balances", async () => {
      const bnb = await publicClient.getBalance({ address: account.address });
      let usdc = (await publicClient.readContract({ address: USDC_MOCK, abi: erc20Abi, functionName: "balanceOf", args: [account.address] })) as bigint;
      console.log(`tBNB      ${formatEther(bnb)}`);
      console.log(`USDCMock  ${formatUnits(usdc, DECIMALS)}`);
      if (bnb === 0n) throw new Error("No tBNB: fund the account from a BSC testnet faucet first.");

      if (usdc < SHIELD_AMOUNT) {
        const mintAmount = MINT_TARGET - usdc;
        console.log(`minting ${formatUnits(mintAmount, DECIMALS)} USDCMock (public mint on the mock token)`);
        const hash = await walletClient.writeContract({ address: USDC_MOCK, abi: erc20Abi, functionName: "mint", args: [account.address, mintAmount] });
        const rcpt = await publicClient.waitForTransactionReceipt({ hash });
        if (rcpt.status !== "success") throw new Error(`mint reverted: ${hash}`);
        run.mintTx = hash;
        usdc = (await publicClient.readContract({ address: USDC_MOCK, abi: erc20Abi, functionName: "balanceOf", args: [account.address] })) as bigint;
        console.log(`mint tx   ${hash}\nUSDCMock  ${formatUnits(usdc, DECIMALS)}`);
      }
      run.tBNB = formatEther(bnb);
    });

    // Registry cross-check: the wrapper we are about to use is the registered one for USDCMock.
    await step("registry check", async () => {
      const reg = await sdk.registry.getConfidentialToken(USDC_MOCK);
      console.log(JSON.stringify(reg));
      if (!reg?.isValid || reg.confidentialTokenAddress.toLowerCase() !== CUSDC_MOCK.toLowerCase()) {
        throw new Error("Registry does not list cUSDCMock as the valid wrapper for USDCMock");
      }
    });

    const wrapped = sdk.createWrappedToken(CUSDC_MOCK);

    // ---- b. shield
    const shield = await step("b. shield USDCMock -> cUSDCMock", async () => {
      console.log(`ERC-1363 single-tx path: ${await wrapped.isPayable()}`);
      const res = await wrapped.shield(SHIELD_AMOUNT);
      console.log(`shield tx ${res.txHash}`);
      return res;
    });
    run.shieldTx = shield.txHash;
    run.shieldAmount = SHIELD_AMOUNT.toString();

    // ---- read what TillProbe holds for us before the transfer (accumulates across runs)
    const readStored = async (): Promise<{ handle: Hex; clear: bigint }> => {
      const handle = (await publicClient.readContract({ address: PROBE, abi: probeAbi, functionName: "receivedOf", args: [account.address] })) as Hex;
      if (handle === ZERO_HANDLE) return { handle, clear: 0n };
      const out = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: PROBE }]);
      return { handle, clear: out[handle] as bigint };
    };
    const before = await step("stored amount before transfer", async () => {
      const r = await readStored();
      console.log(`handle ${r.handle}  plaintext ${r.clear}`);
      return r;
    });

    // ---- c. confidentialTransferAndCall into TillProbe
    const transfer = await step("c. confidentialTransferAndCall -> TillProbe", async () => {
      const res = await wrapped.confidentialTransferAndCall(PROBE, TRANSFER_AMOUNT, "0x");
      console.log(`transfer tx ${res.txHash}`);
      return res;
    });
    run.transferTx = transfer.txHash;
    run.transferAmount = TRANSFER_AMOUNT.toString();

    // ---- d. user decryption
    const balance = await step("d(i). decrypt cUSDCMock balance", async () => {
      const b = await wrapped.balanceOf(account.address);
      console.log(`cUSDCMock balance (decrypted): ${b}  (${formatUnits(b, DECIMALS)})`);
      return b;
    });
    run.decryptedBalance = balance.toString();

    const after = await step("d(ii). decrypt amount stored in TillProbe", async () => {
      const r = await readStored();
      console.log(`handle ${r.handle}  plaintext ${r.clear}`);
      return r;
    });
    run.storedBefore = before.clear.toString();
    run.storedAfter = after.clear.toString();
    run.storedHandle = after.handle;

    const delta = after.clear - before.clear;
    console.log(`\nstored delta ${delta} (sent ${TRANSFER_AMOUNT})`);
    if (delta !== TRANSFER_AMOUNT) throw new Error(`TillProbe stored delta ${delta} != sent ${TRANSFER_AMOUNT}`);

    // Owner view of the running total (the deployer is the owner, so this account may decrypt it).
    if (probeOwner.toLowerCase() === account.address.toLowerCase()) {
      const total = await step("d(iii). decrypt TillProbe running total (owner)", async () => {
        const h = (await publicClient.readContract({ address: PROBE, abi: probeAbi, functionName: "total" })) as Hex;
        const out = await sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: PROBE }]);
        console.log(`total ${out[h]}`);
        return out[h] as bigint;
      });
      run.decryptedTotal = total.toString();
    }

    run.finishedAt = new Date().toISOString();
    run.result = "GREEN";
    console.log("\nPHASE 0 RESULT: GREEN");
  } catch (e) {
    run.result = "RED";
    run.error = describeError(e);
    console.error("\nPHASE 0 RESULT: RED");
    process.exitCode = 1;
  } finally {
    writeFileSync("deployments/phase0-run.json", JSON.stringify(run, null, 2) + "\n");
    sdk.terminate();
  }
}

// The SDK keeps an FHE worker alive after terminate(); exit explicitly so the script ends.
main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(describeError(e));
    process.exit(1);
  },
);
