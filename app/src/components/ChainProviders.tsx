"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { WagmiProvider, createConfig, useAccount, useConnect, useDisconnect } from "wagmi";
import { injected } from "wagmi/connectors";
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
import { getLiteAccount, setLiteAccount, useLiteWallet } from "@/lib/walletlite";
import { RevealProvider } from "@/lib/reveal";
import { Warmup } from "@/components/Warmup";


const wagmiConfig = createConfig({
  chains: [bscTestnet],
  connectors: [injected()],
  transports: { [bscTestnet.id]: chainTransport() },
  ssr: true,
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

/**
 * Keeps wagmi and the page shell's wallet control (walletlite) on the same account. The shell remembers who is connected across
 * pages; when this stack loads it connects wagmi to that account quietly (the wallet already approved this site), and any later
 * connect or disconnect on either side is mirrored to the other.
 */
function WalletBridge() {
  const { address, isConnected, status } = useAccount();
  const { connectAsync, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const lite = useLiteWallet();
  const tried = useRef(false);
  const was = useRef(false);

  // wagmi -> shell
  useEffect(() => {
    if (isConnected && address) {
      was.current = true;
      setLiteAccount(address);
    } else if (was.current && status === "disconnected") {
      was.current = false;
      setLiteAccount(null);
    }
  }, [isConnected, address, status]);

  // shell -> wagmi
  useEffect(() => {
    const mine = getLiteAccount();
    if (mine && status === "disconnected" && !tried.current && connectors[0]) {
      tried.current = true;
      connectAsync({ connector: connectors[0] }).catch(() => {});
    }
    if (!mine && isConnected) disconnect();
  }, [lite.address, status, isConnected, connectors, connectAsync, disconnect]);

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
