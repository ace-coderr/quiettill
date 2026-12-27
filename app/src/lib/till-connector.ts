"use client";

import { createConnector } from "wagmi";
import { bscTestnet } from "./chain";
import { currentProvider, getWallet, switchToBsc, type Eip1193 } from "./walletlite";

/**
 * wagmi's way to the wallet that walletlite holds. It never asks the wallet for permission: connecting only repeats what is already
 * known, so a page load cannot open a wallet window. (wagmi's own injected connector calls wallet_requestPermissions on connect.)
 */
export const tillConnector = createConnector<Eip1193 | null>(() => ({
  id: "quiettill",
  name: "Browser wallet",
  type: "injected",
  async connect() {
    const { address, chainId } = getWallet();
    if (!address || chainId === null) throw new Error("Wallet not connected");
    return { accounts: [address] as never, chainId };
  },
  async disconnect() {},
  async getAccounts() {
    const { address } = getWallet();
    return address ? [address] : [];
  },
  async getChainId() {
    return Number(await currentProvider()?.request({ method: "eth_chainId" }));
  },
  async getProvider() {
    return currentProvider();
  },
  async isAuthorized() {
    return !!getWallet().address;
  },
  async switchChain() {
    await switchToBsc();
    return bscTestnet;
  },
  // walletlite listens to the wallet; ChainProviders passes changes on
  onAccountsChanged() {},
  onChainChanged() {},
  onDisconnect() {},
}));
