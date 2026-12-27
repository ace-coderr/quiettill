// A browser wallet for test runs that behaves like a real extension. The private key stays in this node process (never sent to the page).
// - it announces itself (EIP-6963) and also takes window.ethereum, like MetaMask and Rabby do
// - wallet_requestPermissions always opens a window; eth_requestAccounts only when the site has no permission yet or the wallet is locked
// - a window waits until it is approved or rejected, and a second request meanwhile fails with -32002
// - its network can be another one, a network it does not have fails with 4902, and it can be locked
// - every window it would have opened is written to `prompts`
import { createWalletClient, http, createPublicClient, parseGwei } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";

const RPC = process.env.BSC_TESTNET_RPC || "https://bsc-testnet-rpc.publicnode.com";
// What the test wallets offer per unit of gas. The testnet accepts far less than the default.
const GAS_PRICE = parseGwei(process.env.GAS_GWEI || "1");
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'%3E%3Crect width='32' height='32' fill='%23888'/%3E%3C/svg%3E";
const fail = (code, message, data) => Object.assign(new Error(message), { code, data });

export function createTestWallet({ privateKey, name = "MetaMask", rdns = "io.metamask", auto = false, chain = 97, networks = [1, 97], connected = false, addMoves = true, log = () => {} }) {
  const account = privateKeyToAccount(privateKey);
  const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
  const client = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
  const known = new Set(networks);
  const pages = new Set();
  let open = null; // the window on screen: { kind, approve, reject }

  const w = {
    name, rdns, address: account.address, auto, chain, connected, locked: false,
    shown: account.address, // the account it shares
    mute: false, // never answers, like an extension that is still starting
    silent: false, // changes network without telling the page
    prompts: [],
    signed: [],
    get pending() { return open?.kind ?? null; },
    async approve() { const o = open; if (!o) throw new Error(`${name}: nothing to approve`); open = null; await o.approve(); },
    async reject() { const o = open; if (!o) throw new Error(`${name}: nothing to reject`); open = null; o.reject(fail(4001, "User rejected the request.")); },
    async emit(ev, ...args) { await Promise.all([...pages].map((p) => p.evaluate((id, e, a) => window.__testWallets?.[id]?.emit(e, a), rdns, ev, args).catch(() => {}))); },
    async lock() { w.locked = true; if (w.connected) await w.emit("accountsChanged", []); },
    async unlock() { w.locked = false; if (w.connected) await w.emit("accountsChanged", [w.shown]); },
    async setChain(id) { w.chain = id; known.add(id); if (!w.silent) await w.emit("chainChanged", `0x${id.toString(16)}`); },
    async setAccount(a) { w.shown = a; await w.emit("accountsChanged", [a]); },
    async attach(page) {
      if (pages.has(page)) return;
      pages.add(page);
      page.once("close", () => pages.delete(page));
      await page.exposeFunction(`__wallet_${rdns.replace(/\W/g, "_")}`, async (method, params) => {
        try {
          return { ok: (await request(method, params ?? [])) ?? null };
        } catch (e) {
          return { error: { code: e.code ?? -32000, message: String(e.shortMessage ?? e.message ?? e), data: e.data } };
        }
      });
      await page.evaluateOnNewDocument(announce, { rdns, name, icon: ICON });
    },
  };

  /** Opens a window and waits for the person. */
  const ask = (kind, act) => {
    if (open) throw fail(-32002, `Request of type '${kind}' already pending for origin. Please wait.`);
    w.prompts.push(kind);
    return new Promise((resolve, reject) => {
      open = { kind, approve: async () => { try { resolve(await act()); } catch (e) { reject(e); } }, reject };
      if (w.auto) setTimeout(() => open && w.approve(), 60);
    });
  };
  const allow = async () => { const first = !w.connected || w.locked; w.connected = true; w.locked = false; if (first) await w.emit("accountsChanged", [w.shown]); return [w.shown]; };
  const need = () => { if (!w.connected || w.locked) throw fail(4100, "The requested account and/or method has not been authorized by the user."); };

  async function request(method, params) {
    if (w.mute) return new Promise(() => {});
    switch (method) {
      case "eth_accounts": return w.connected && !w.locked ? [w.shown] : [];
      case "eth_chainId": return `0x${w.chain.toString(16)}`;
      case "net_version": return String(w.chain);
      case "eth_requestAccounts": return w.connected && !w.locked ? [w.shown] : ask("connect", allow);
      case "wallet_requestPermissions": return ask("permissions", async () => [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: await allow() }] }]);
      case "wallet_revokePermissions": w.connected = false; await w.emit("accountsChanged", []); return null;
      case "wallet_switchEthereumChain": {
        const id = Number(params[0].chainId);
        if (!known.has(id)) throw fail(4902, `Unrecognized chain ID "${params[0].chainId}". Try adding the chain using wallet_addEthereumChain first.`);
        if (id === w.chain) return null;
        return ask("switch", async () => (await w.setChain(id), null));
      }
      case "wallet_addEthereumChain": {
        const c = params[0];
        const id = Number(c?.chainId);
        if (!id || !c.chainName || !c.rpcUrls?.[0]?.startsWith("https://") || !c.nativeCurrency?.symbol || c.nativeCurrency.decimals !== 18) throw fail(-32602, "Invalid network parameters.");
        return ask("add network", async () => { known.add(id); if (addMoves) await w.setChain(id); return null; });
      }
      case "personal_sign": need(); w.signed.push(method); return account.signMessage({ message: { raw: params[0] } });
      case "eth_signTypedData_v4": {
        need();
        w.signed.push(method);
        const typed = JSON.parse(params[1]);
        const { EIP712Domain, ...types } = typed.types;
        return account.signTypedData({ domain: typed.domain, types, primaryType: typed.primaryType, message: typed.message });
      }
      case "eth_sendTransaction": {
        need();
        if (w.chain !== 97) throw fail(-32603, "The test wallet only sends on BSC testnet.");
        w.signed.push(method);
        const t = params[0];
        const hash = await client.sendTransaction({ to: t.to, data: t.data, value: t.value ? BigInt(t.value) : 0n, gas: t.gas ? BigInt(t.gas) : undefined, maxFeePerGas: GAS_PRICE, maxPriorityFeePerGas: GAS_PRICE });
        log("tx", t.to, hash);
        return hash;
      }
      default: return pub.request({ method, params });
    }
  }
  return w;
}

/** Runs in the page. */
function announce({ rdns, name, icon }) {
  const handlers = {};
  const call = window[`__wallet_${rdns.replace(/\W/g, "_")}`];
  const provider = {
    isMetaMask: true,
    isRabby: /rabby/i.test(name) || undefined,
    request: async ({ method, params }) => {
      const r = await call(method, params ?? []);
      if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data });
      return r.ok;
    },
    on: (ev, fn) => ((handlers[ev] ||= []).push(fn), provider),
    removeListener: (ev, fn) => ((handlers[ev] = (handlers[ev] || []).filter((f) => f !== fn)), provider),
  };
  (window.__testWallets ||= {})[rdns] = { emit: (ev, args) => (handlers[ev] || []).forEach((f) => f(...args)) };
  window.ethereum = provider; // the last extension to load wins, as in a real browser
  const detail = Object.freeze({ info: Object.freeze({ uuid: `test-${rdns}`, name, icon, rdns }), provider });
  const say = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
  window.addEventListener("eip6963:requestProvider", say);
  say();
}

/** For the live passes: one wallet on the right network that approves its windows by itself. */
export async function injectWallet(page, privateKey, log = () => {}) {
  const w = createTestWallet({ privateKey, auto: true, log });
  await w.attach(page);
  return w.address;
}
