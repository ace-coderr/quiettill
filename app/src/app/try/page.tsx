"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { PageHead, Receipt, Steps } from "@/components/ui";
import { ConnectButton } from "@/components/NavWallet";
import { useWalletState } from "@/lib/walletlite";

/** The checklist reads the chain and signs, so its code loads only once a wallet is connected. */
const TryFlow = dynamic(() => import("./TryFlow"), { ssr: false });

const INTRO = [
  { title: "Connect a wallet", detail: "MetaMask or any wallet in your browser.", state: "now" as const },
  { title: "Switch to BNB Smart Chain testnet", detail: "One click. Your wallet adds the network if it does not have it.", state: "todo" as const },
  { title: "Get free test BNB for fees", detail: "From the official faucet. It is worth nothing and takes a minute.", state: "todo" as const },
  { title: "Get test dollars", detail: "One click mints 100 free test dollars and locks them. The lock shows 100 on chain; what you spend afterwards is locked.", state: "todo" as const },
  { title: "Open a till", detail: "Give your business a name. You are the merchant now.", state: "todo" as const },
  { title: "Create an invoice", detail: "Type an amount and your second account\u2019s address. The amount is locked on your device before it is sent.", state: "todo" as const },
  { title: "Pay it from a second wallet", detail: "Open the pay link with another account and pay. Name that account on the invoice and only the two of you can read the amount.", state: "todo" as const },
];

/** The shortest road from an empty wallet to a paid invoice. The first screen needs no wallet code at all. */
export default function TryPage() {
  const { address } = useWalletState();
  if (address) return <TryFlow />;
  return (
    <div className="wrap page">
      <PageHead eyebrow="Try it yourself · about five minutes" title="From an empty wallet to a paid invoice" lede={<>Seven small steps, all on the BNB testnet with free test money. Each step turns blue when the chain confirms it.</>}>Get a brand new wallet through setup, open a till, create a locked invoice and pay it from a second account, with a hint at every step.</PageHead>

      <div className="grid2">
        <Receipt title="Your checklist" tag="step 1 of 7">
          <Steps items={INTRO.map((i) => ({ ...i }))} />
        </Receipt>

        <Receipt title="Do this next" tag="one click each">
          <div className="stack">
            <p>You need a wallet to hold your test money and sign. Nothing is sent until you approve it.</p>
            <ConnectButton />
          </div>
        </Receipt>
      </div>

      <div className="plain" style={{ marginTop: 24 }}>
        <h3>Want to see it before you try it?</h3>
        <p className="muted">
          The <Link href="/tour">guided tour</Link> shows real values from live tills with no wallet at all. <Link href="/docs">The docs</Link> explain who can read what.
        </p>
      </div>
    </div>
  );
}
