import type { ReactNode } from "react";
import { ChainProviders } from "@/components/ChainProviders";

/** Pages that read or write on the user's behalf. They get the wallet and encryption stack; the rest of the site does not. */
export default function ChainLayout({ children }: { children: ReactNode }) {
  return <ChainProviders>{children}</ChainProviders>;
}
