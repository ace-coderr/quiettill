// A browser wallet for test runs: window.ethereum backed by a private key held in this node process (never sent to the page).
import { createWalletClient, http, createPublicClient, parseGwei } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";

const RPC = process.env.BSC_TESTNET_RPC || "https://bsc-testnet-rpc.publicnode.com";
// What the test wallets offer per unit of gas. The testnet accepts far less than the default.
const GAS_PRICE = parseGwei(process.env.GAS_GWEI || "1");

export async function injectWallet(page, privateKey, log = () => {}) {
  const account = privateKeyToAccount(privateKey);
  const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
  const wallet = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
  await page.exposeFunction("__walletRequest", async (method, params) => {
    switch (method) {
      case "eth_requestAccounts":
      case "eth_accounts":
        return [account.address];
      case "eth_chainId":
        return "0x61";
      case "net_version":
        return "97";
      case "wallet_switchEthereumChain":
      case "wallet_addEthereumChain":
      case "wallet_requestPermissions":
        return null;
      case "personal_sign": {
        const [msg] = params;
        return account.signMessage({ message: { raw: msg } });
      }
      case "eth_signTypedData_v4": {
        const typed = JSON.parse(params[1]);
        const { EIP712Domain, ...types } = typed.types;
        return account.signTypedData({ domain: typed.domain, types, primaryType: typed.primaryType, message: typed.message });
      }
      case "eth_sendTransaction": {
        const t = params[0];
        const hash = await wallet.sendTransaction({ to: t.to, data: t.data, value: t.value ? BigInt(t.value) : 0n, gas: t.gas ? BigInt(t.gas) : undefined, maxFeePerGas: GAS_PRICE, maxPriorityFeePerGas: GAS_PRICE });
        log("tx", t.to, hash);
        return hash;
      }
      default:
        return pub.request({ method, params });
    }
  });
  await page.evaluateOnNewDocument(() => {
    const handlers = {};
    window.ethereum = {
      isMetaMask: true,
      request: async ({ method, params }) => {
        try {
          return await window.__walletRequest(method, params ?? []);
        } catch (e) {
          const err = new Error(String(e.message || e));
          err.code = -32000;
          throw err;
        }
      },
      on: (ev, fn) => ((handlers[ev] ||= []).push(fn), window.ethereum),
      removeListener: (ev, fn) => ((handlers[ev] = (handlers[ev] || []).filter((f) => f !== fn)), window.ethereum),
    };
  });
  return account.address;
}
