"use client";

import "@/lib/route-boot";
import { useState, type ReactNode } from "react";
import { WagmiProvider, createConfig, http, fallback } from "wagmi";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ZamaProvider } from "@zama-fhe/react-sdk";
import { createConfig as createZamaConfig } from "@zama-fhe/react-sdk/wagmi";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet as zamaBscTestnet, type FheChain } from "@zama-fhe/sdk/chains";
import { memoryStorage } from "@zama-fhe/sdk";
import { bscTestnet, RPC_FALLBACK, RPC_LOGS, RPC_PRIMARY } from "@/lib/chain";
import { readPref, routedFetch } from "@/lib/route";
import { RevealProvider } from "@/lib/reveal";
import { HowDrawerProvider } from "@/components/HowDrawer";
import { Warmup } from "@/components/Warmup";

const wagmiConfig = createConfig({
  chains: [bscTestnet],
  connectors: [injected()],
  // Every read goes through routedFetch: direct when Quiet Route is off, through the mixnet (never directly) when it is on.
  transports: { [bscTestnet.id]: fallback([http(RPC_PRIMARY, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 }), // the second host is on port 443 while Quiet Route is on: the mixnet exit only carries standard web ports
    http(readPref() ? RPC_LOGS : RPC_FALLBACK, { fetchFn: routedFetch, timeout: 100_000, retryCount: 1 })]) },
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

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 8_000, refetchOnWindowFocus: false, retry: 1 } } }),
  );
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ZamaProvider config={zamaConfig}>
          <RevealProvider>
            <HowDrawerProvider>{children}</HowDrawerProvider>
            <Warmup />
          </RevealProvider>
        </ZamaProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
