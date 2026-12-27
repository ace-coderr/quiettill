"use client";

import { useEffect, type ReactNode } from "react";
import { WagmiProvider, createConfig } from "wagmi";
import { connect, disconnect } from "wagmi/actions";
import { QueryClientProvider } from "@tanstack/react-query";
import { ZamaProvider } from "@zama-fhe/react-sdk";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet as zamaBscTestnet, type FheChain } from "@zama-fhe/sdk/chains";
import { memoryStorage } from "@zama-fhe/sdk";
import { bscTestnet } from "@/lib/chain";
import { RPC_PRIMARY } from "@/lib/consts";
import { chainTransport } from "@/lib/chain-read";
import { readPref } from "@/lib/route";
import { queryClient } from "@/lib/query";
import { currentProvider, getWallet, subscribeWallet } from "@/lib/walletlite";
import { tillConnector } from "@/lib/till-connector";
import { RevealProvider } from "@/lib/reveal";
import { Warmup } from "@/components/Warmup";

const wagmiConfig = createConfig({
  chains: [bscTestnet],
  connectors: [tillConnector],
  multiInjectedProviderDiscovery: false, // walletlite finds the wallets; two lists could disagree
  storage: null, // and it remembers the choice
  transports: { [bscTestnet.id]: chainTransport() },
});

// The Zama bscTestnet preset, with its FHE-side chain reads pointed at the same public RPC.
const fheChain = { ...zamaBscTestnet, network: RPC_PRIMARY } as const satisfies FheChain;
const zamaConfig = createZamaConfig({
  chains: [fheChain],
  wagmiConfig,
  storage: memoryStorage, // permits live in memory only: closing the tab forgets them
  // With Quiet Route on, encryption runs on the page's main thread: a worker has its own network stack that the route cannot reach.
  relayers: { [fheChain.id]: web({ offloadEncrypt: readPref() ? false : "auto" }) },
});

/** Repeats every change of the app's wallet state to wagmi, one at a time. One direction only: wagmi never decides who is connected. */
function followWallet() {
  const connector = wagmiConfig.connectors[0]!;
  let queue = Promise.resolve();
  let provider = currentProvider();
  const step = async () => {
    const { address, chainId } = getWallet();
    const now = wagmiConfig.state.connections.get(connector.uid);
    if (now && (!address || chainId === null || provider !== currentProvider())) await disconnect(wagmiConfig, { connector });
    provider = currentProvider();
    if (!address || chainId === null) return;
    const live = wagmiConfig.state.connections.get(connector.uid);
    if (!live) await connect(wagmiConfig, { connector });
    else if (live.accounts[0] !== address || live.chainId !== chainId) connector.emitter.emit("change", { accounts: [address], chainId });
  };
  const follow = () => {
    queue = queue.then(step).catch((e) => console.error("wallet:", e));
  };
  follow();
  return subscribeWallet(follow);
}

function WalletBridge() {
  useEffect(followWallet, []);
  return null;
}

/** The full wallet and encryption stack. Only the pages that read or write on the user's behalf mount this. */
export function ChainProviders({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>
        <ZamaProvider config={zamaConfig}>
          <RevealProvider>
            <WalletBridge />
            {children}
            <Warmup />
          </RevealProvider>
        </ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
