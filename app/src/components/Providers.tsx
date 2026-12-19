"use client";

import "@/lib/route-boot";
import type { ReactNode } from "react";
import { HowDrawerProvider } from "@/components/HowDrawer";

/**
 * The page shell's providers: only what every page needs. The wallet and encryption stack is separate (ChainProviders) and is
 * mounted only by the pages that use it, so the home page, tour, docs, privacy page and 404 never load it.
 */
export function Providers({ children }: { children: ReactNode }) {
  return <HowDrawerProvider>{children}</HowDrawerProvider>;
}
