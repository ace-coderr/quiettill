/**
 * ERC-8004 agent identity, the part that is the same everywhere: the registry, the lookup and how its untrusted text is
 * handled. No browser or Node code in here. mcp/src/agent-identity.ts is a copy of this file (a test keeps them equal).
 *
 * Everything an identity says about itself was written by whoever registered it. It is data: shown as plain text, cut to
 * a fixed length, never as HTML, never as an instruction, and its images are never loaded.
 */

/** Official ERC-8004 Identity Registry on BNB Smart Chain testnet (erc-8004/erc-8004-contracts and bnb-chain/bnbagent-sdk). */
export const IDENTITY_REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e" as const;
export const IDENTITY_CHAIN_ID = 97;
export const AGENT_REGISTRY_ID = `eip155:${IDENTITY_CHAIN_ID}:${IDENTITY_REGISTRY}` as const;
export const OWN_METADATA_ORIGIN = "https://quiettill.vercel.app";
export const IDENTITY_CAVEAT = "Registered means it has an on-chain identity. It does not mean QuietTill vouches for it.";

export const MAX_METADATA_BYTES = 16_384;
const MAX_NAME = 60;
const MAX_DESCRIPTION = 240;

/** scripts/lens/AgentLens.sol, compiled with solc 0.8.24. Sent with an eth_call, never deployed. */
export const LENS_BYTECODE =
  "0x608060405234801561000f575f80fd5b506106118061001d5f395ff3fe608060405234801561000f575f80fd5b5060043610610029575f3560e01c80637c2fa7e71461002d575b5f80fd5b61004061003b3660046103d9565b610059565b6040516100509493929190610432565b60405180910390f35b6040516370a0823160e01b81526001600160a01b0382811660048301525f91829182916060918716906370a0823190602401602060405180830381865afa1580156100a6573d5f803e3d5ffd5b505050506040513d601f19601f820116820180604052508101906100ca919061047d565b5f036100ed57505060408051602081019091525f808252925082915081906102ae565b5f6100f7876102b7565b90505b80156102ac576040516331a9108f60e11b81525f199190910160048201819052906001600160a01b038781169190891690636352211e90602401602060405180830381865afa15801561014f573d5f803e3d5ffd5b505050506040513d601f19601f820116820180604052508101906101739190610494565b6001600160a01b03161480156101f957506040516233950960e01b8152600481018290526001600160a01b0380881691908916906233950990602401602060405180830381865afa1580156101ca573d5f803e3d5ffd5b505050506040513d601f19601f820116820180604052508101906101ee9190610494565b6001600160a01b0316145b156102a75760405163c87b56dd60e01b8152600481018290525f906001600160a01b0389169063c87b56dd906024015f60405180830381865afa158015610242573d5f803e3d5ffd5b505050506040513d5f823e601f3d908101601f1916820160405261026991908101906104c3565b905061200081511115610296575060408051602081019091525f81526001955090935084925090506102ae565b600195509093505f925090506102ae565b6100fa565b505b92959194509250565b5f6102c2825f610348565b6102cd57505f919050565b5f60015b6102db8482610348565b156102f5579050806102ee60028261057f565b90506102d1565b60016103018383610596565b1115610341575f600261031483856105a9565b61031e91906105bc565b905061032a8582610348565b156103375780925061033b565b8091505b506102f5565b9392505050565b6040516331a9108f60e11b8152600481018290525f906001600160a01b03841690636352211e90602401602060405180830381865afa9250505080156103ab575060408051601f3d908101601f191682019092526103a891810190610494565b60015b6103b657505f6103bc565b60019150505b92915050565b6001600160a01b03811681146103d6575f80fd5b50565b5f80604083850312156103ea575f80fd5b82356103f5816103c2565b91506020830135610405816103c2565b809150509250929050565b5f5b8381101561042a578181015183820152602001610412565b50505f910152565b84151581528360208201528215156040820152608060608201525f82518060808401526104668160a0850160208701610410565b601f01601f19169190910160a00195945050505050565b5f6020828403121561048d575f80fd5b5051919050565b5f602082840312156104a4575f80fd5b8151610341816103c2565b634e487b7160e01b5f52604160045260245ffd5b5f602082840312156104d3575f80fd5b815167ffffffffffffffff808211156104ea575f80fd5b818401915084601f8301126104fd575f80fd5b81518181111561050f5761050f6104af565b604051601f8201601f19908116603f01168101908382118183101715610537576105376104af565b8160405282815287602084870101111561054f575f80fd5b610560836020830160208801610410565b979650505050505050565b634e487b7160e01b5f52601160045260245ffd5b80820281158282048414176103bc576103bc61056b565b818103818111156103bc576103bc61056b565b808201808211156103bc576103bc61056b565b5f826105d657634e487b7160e01b5f52601260045260245ffd5b50049056fea26469706673582212209fb679a8e05ce2883e6bc75b5e6e9ca46d09ce382b50e12aa05b15c89c0550ff64736f6c63430008180033" as const;

export const LENS_ABI = [
  {
    type: "function",
    name: "find",
    stateMutability: "view",
    inputs: [
      { name: "registry", type: "address" },
      { name: "who", type: "address" },
    ],
    outputs: [
      { name: "found", type: "bool" },
      { name: "agentId", type: "uint256" },
      { name: "uriTooLong", type: "bool" },
      { name: "uri", type: "string" },
    ],
  },
] as const;

export interface Found {
  agentId: bigint;
  uri: string;
  uriTooLong: boolean;
}

/** One eth_call. null means the registry answered and there is no identity; a failure to ask throws. */
export async function findAgent(client: { readContract: (args: never) => Promise<unknown> }, who: `0x${string}`): Promise<Found | null> {
  const args = { code: LENS_BYTECODE, abi: LENS_ABI, functionName: "find", args: [IDENTITY_REGISTRY, who] };
  const [found, agentId, uriTooLong, uri] = (await client.readContract(args as never)) as readonly [boolean, bigint, boolean, string];
  return found ? { agentId, uri, uriTooLong } : null;
}

/** One short printable line: control, direction-override and zero-width characters are removed. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const flat = value
    .slice(0, max * 8)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * A metadata address we are willing to request at all: https, a public host name, the normal port, no password in it.
 * IP literals are refused outright. The MCP server additionally checks what the name resolves to.
 */
export function publicMetadataUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  if (host.startsWith("[") || /^[0-9.]+$/.test(host) || !host.includes(".")) return null;
  if (/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$/.test(host)) return null;
  return u;
}

export type AgentUri = { kind: "onchain"; text: string } | { kind: "https"; url: URL } | { kind: "unsupported" };

export function readAgentUri(uri: string): AgentUri {
  const data = /^data:application\/json(?:;charset=utf-8)?(;base64)?,(.*)$/is.exec(uri);
  if (data) {
    try {
      const text = data[1] ? new TextDecoder().decode(Uint8Array.from(atob(data[2]!), (c) => c.charCodeAt(0))) : decodeURIComponent(data[2]!);
      return { kind: "onchain", text };
    } catch {
      return { kind: "unsupported" };
    }
  }
  const url = publicMetadataUrl(uri);
  return url ? { kind: "https", url } : { kind: "unsupported" };
}

export interface Registration {
  name: string;
  description: string;
  /** The file names this agent id on this registry. */
  listsThisAgent: boolean;
}

export function parseRegistration(text: string, agentId: bigint): Registration | null {
  if (text.length > MAX_METADATA_BYTES) return null;
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
  const o = doc as Record<string, unknown>;
  const name = cleanText(o.name, MAX_NAME);
  if (!name) return null;
  const list = Array.isArray(o.registrations) ? o.registrations.slice(0, 32) : [];
  const listsThisAgent = list.some((r) => {
    const e = (r ?? {}) as Record<string, unknown>;
    return String(e.agentId) === agentId.toString() && String(e.agentRegistry).toLowerCase() === AGENT_REGISTRY_ID.toLowerCase();
  });
  return { name, description: cleanText(o.description, MAX_DESCRIPTION), listsThisAgent };
}

/**
 * Why a name is or is not shown:
 *   ok        read from the registration file (the agent's own words);
 *   unlisted  the file is on QuietTill's site but does not name this agent id, so it is someone borrowing the file;
 *   deferred  the file is on somebody else's server and was not requested;
 *   unreadable  it could not be fetched or is not a registration file.
 */
export type NameState = "ok" | "unlisted" | "deferred" | "unreadable";

export interface Profile {
  nameState: NameState;
  name: string | null;
  description: string | null;
  /** Where the file lives: a host name, or null for a file stored on chain. */
  host: string | null;
}

/**
 * Turns a lookup into what may be shown. `fetchText` gets a checked https address and returns the body; it is only
 * called when `mayFetch` allows it, because asking somebody else's server tells it who is looking.
 */
export async function readProfile(found: Found, fetchText: (url: URL) => Promise<string>, mayFetch: (url: URL) => boolean = () => true): Promise<Profile> {
  const none = (nameState: NameState, host: string | null): Profile => ({ nameState, name: null, description: null, host });
  if (found.uriTooLong) return none("unreadable", null);
  const uri = readAgentUri(found.uri);
  if (uri.kind === "unsupported") return none("unreadable", null);
  const host = uri.kind === "https" ? uri.url.host : null;
  let text: string;
  if (uri.kind === "onchain") text = uri.text;
  else {
    if (!mayFetch(uri.url)) return none("deferred", host);
    try {
      text = await fetchText(uri.url);
    } catch {
      return none("unreadable", host);
    }
  }
  const reg = parseRegistration(text, found.agentId);
  if (!reg) return none("unreadable", host);
  if (uri.kind === "https" && uri.url.origin === OWN_METADATA_ORIGIN && !reg.listsThisAgent) return none("unlisted", host);
  return { nameState: "ok", name: reg.name, description: reg.description || null, host };
}
