// Read-only: confirms the ERC-8004 Identity Registry on BSC testnet (code, implementation, interface) and tries the
// lookup the app uses.  npx tsx scripts/check-registry.ts [address]
import { createPublicClient, http, parseAbi, toFunctionSelector, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
import { IDENTITY_REGISTRY as A, findAgent } from "../app/src/lib/agent-identity";

const c = createPublicClient({ chain: bscTestnet, transport: http("https://bsc-testnet-rpc.publicnode.com") });
const abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function getVersion() view returns (string)",
  "function supportsInterface(bytes4) view returns (bool)",
  "function ownerOf(uint256) view returns (address)",
  "function getAgentWallet(uint256) view returns (address)",
  "function getIdentityRegistry() view returns (address)",
]);
const size = async (address: Hex) => (((await c.getCode({ address }))?.length ?? 2) - 2) / 2;
console.log("chain", await c.getChainId(), "| registry", A, "| code bytes", await size(A));
const slot = (await c.getStorageAt({ address: A, slot: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" })) as Hex;
const impl = `0x${slot.slice(-40)}` as Hex;
const implCode = (await c.getCode({ address: impl })) ?? "0x";
console.log("implementation (EIP-1967)", impl, "| code bytes", (implCode.length - 2) / 2);
for (const f of ["name", "symbol", "getVersion"] as const) console.log(f, "=", await c.readContract({ address: A, abi, functionName: f }));
console.log("ERC-721", await c.readContract({ address: A, abi, functionName: "supportsInterface", args: ["0x80ac58cd"] }), "| ERC-721 metadata", await c.readContract({ address: A, abi, functionName: "supportsInterface", args: ["0x5b5e139f"] }));
for (const sig of ["register(string)", "setAgentURI(uint256,string)", "tokenURI(uint256)"]) console.log("has", sig, implCode.includes(toFunctionSelector(sig).slice(2)));
console.log("getAgentWallet(1) answers", await c.readContract({ address: A, abi, functionName: "getAgentWallet", args: [1n] }));
console.log("ReputationRegistry points back to it:", (await c.readContract({ address: "0x8004B663056A597Dffe9eCcC1965A193B7388713", abi, functionName: "getIdentityRegistry" })) === A);
const who = (process.argv[2] ?? (await c.readContract({ address: A, abi, functionName: "ownerOf", args: [0n] }))) as Hex;
const t = Date.now();
const found = await findAgent(c as never, who);
console.log("lookup", who, "->", found ? `agent #${found.agentId}, uri ${found.uri.slice(0, 70)}` : "no identity", `(${Date.now() - t} ms)`);
