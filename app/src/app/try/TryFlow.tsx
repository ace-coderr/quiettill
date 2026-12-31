"use client";

import Link from "next/link";
import { useState } from "react";
import { useReadContract } from "wagmi";
import { parseAbi } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { ChainError, ChainErrorBox, ChainValue, ErrorNote, Loading, PageFor, Receipt, Steps, PageHead } from "@/components/ui";
import { ConnectButton } from "@/components/NavWallet";
import { NetworkUnknown, SwitchNetwork } from "@/components/Wallet";
import { ChainProviders } from "@/components/ChainProviders";
import { FAUCET_URL, bscTestnet } from "@/lib/chain";
import { erc20Abi, useAction, usePc, useSend, useTbnb, useWallet } from "@/lib/hooks";
import { A, invoicesFor, payLink, useActiveMerchant } from "@/lib/till";
import { ZERO_HANDLE, errorText, fmtUnits } from "@/lib/format";
import { seenPaid } from "@/lib/seen-paid";

const lockedAbi = parseAbi(["function confidentialBalanceOf(address) view returns (bytes32)"]);

/** The shortest road from an empty wallet to a paid invoice. Every step reads the chain, so it shows what is really done. */
function TryInner() {
  const w = useWallet();
  const gas = useTbnb(w.address);
  const sdk = useZamaSDK();
  const pc = usePc();
  const send = useSend();
  const dollars = useAction();
  const [phase, setPhase] = useState("");
  const m = useActiveMerchant(w.address);
  const usdc = useReadContract({ address: A.usdc, abi: erc20Abi, functionName: "balanceOf", args: [w.address!], chainId: bscTestnet.id, query: { enabled: !!w.address } });

  // Dollars that were already locked leave the public balance at zero, so the locked balance is looked at too (only whether it exists).
  const locked = useReadContract({ address: A.token, abi: lockedAbi, functionName: "confidentialBalanceOf", args: [w.address!], chainId: bscTestnet.id, query: { enabled: !!w.address } });
  const dollarsRead = { data: usdc.data !== undefined && locked.data !== undefined ? true : undefined, isError: (usdc.isError && usdc.data === undefined) || (locked.isError && locked.data === undefined), isFetching: usdc.isFetching || locked.isFetching, refetch: () => Promise.all([usdc.refetch(), locked.refetch()]) };

  const hasTill = !!m.active;
  const rows = m.active ? invoicesFor(m.data, m.active.id) : [];
  const latest = rows[0]; // newest first
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const link = hasTill && latest ? payLink(origin, m.active!.id, latest.invoiceId) : null;
  const hasDollars = (usdc.data !== undefined && usdc.data > 0n) || (locked.data !== undefined && locked.data !== ZERO_HANDLE);
  const [shielded, setShielded] = useState(false);

  const state = (done: boolean, now: boolean): "done" | "now" | "todo" => (done ? "done" : now ? "now" : "todo");
  const s1 = w.isConnected;
  const s2 = w.ready;
  const s3 = s2 && gas.enough;
  const s4 = s3 && (hasDollars || shielded);
  const s5 = s4 && hasTill;
  const s6 = s5 && rows.length > 0;
  // Public events show that a payment arrived, never that it was enough: "paid" comes only from the merchant unlocking it.
  const arrived = rows.some((r) => r.attempts.length > 0);
  const s7 = s6 && rows.some((r) => seenPaid(w.address!, m.active!.id, r.invoiceId));
  const firstOpen = !s1 ? 1 : !s2 ? 2 : !s3 ? 3 : !s4 ? 4 : !s5 ? 5 : !s6 ? 6 : !s7 ? 7 : 8;
  const items = [
    { title: "Connect a wallet", detail: "MetaMask or any wallet in your browser.", state: state(s1, firstOpen === 1) },
    { title: "Switch to BNB Smart Chain testnet", detail: "One click. Your wallet adds the network if it does not have it.", state: state(s2, firstOpen === 2) },
    { title: "Get free test BNB for fees", detail: "From the official faucet. It is worth nothing and takes a minute.", state: state(s3, firstOpen === 3) },
    { title: "Get test dollars", detail: "One click mints 100 free test dollars and locks them. The lock shows 100 on chain; what you spend afterwards is locked.", state: state(s4, firstOpen === 4) },
    { title: "Open a till", detail: "Give your business a name. You are the merchant now.", state: state(s5, firstOpen === 5) },
    { title: "Create an invoice", detail: "Type an amount and your second account\u2019s address. The amount is locked on your device before it is sent.", state: state(s6, firstOpen === 6) },
    { title: "Pay it from a second wallet", detail: "Open the pay link with another account and pay. Name that account on the invoice and only the two of you can read the amount.", state: state(s7, firstOpen === 7) },
  ] as const;

  return (
    <div className="wrap page">
      <PageHead eyebrow="Try it yourself · about five minutes" title="From an empty wallet to a paid invoice" lede={<>Seven small steps, all on the BNB testnet with free test money. Each step turns blue when the chain confirms it.</>}>Get a brand new wallet through setup, open a till, create a locked invoice and pay it from a second account, with a hint at every step.</PageHead>

      <div className="grid2">
        <Receipt title="Your checklist" tag={`step ${Math.min(firstOpen, 7)} of 7`}>
          <Steps items={items.map((i) => ({ ...i }))} />
        </Receipt>

        <Receipt title="Do this next" tag="one click each">
          <div className="stack">
            {firstOpen === 1 && (
              <>
                <p>You need a wallet to hold your test money and sign. Nothing is sent until you approve it.</p>
                <ConnectButton />
              </>
            )}
            {firstOpen === 2 &&
              (w.wrongNetwork ? (
                <>
                  <p>Your wallet is on another network. Switching is free and changes nothing about your accounts.</p>
                  <SwitchNetwork seal />
                </>
              ) : (
                <NetworkUnknown />
              ))}
            {firstOpen === 3 && gas.low && (
              <>
                <p>
                  Fees on the testnet are paid in test BNB. The official faucet gives some away for free. Paste your address there, then come back: this page notices by itself.
                </p>
                <a className="btn seal" href={FAUCET_URL} target="_blank" rel="noreferrer">
                  Open the BNB testnet faucet
                </a>
                <p className="small muted" style={{ margin: 0 }}>
                  Your balance now: {(Number(gas.value) / 1e18).toFixed(4)} test BNB. You need about 0.003.
                </p>
              </>
            )}
            {firstOpen === 3 && !gas.low && (
              <>
                <p>Checking your test BNB, which pays the fees.</p>
                <p className="small" style={{ margin: 0 }}>
                  Your balance now: {gas.failed ? <ChainError q={gas.read} /> : <span role="status">reading…</span>}
                </p>
              </>
            )}
            {firstOpen === 4 && !dollarsRead.data && (dollarsRead.isError ? <ChainErrorBox q={dollarsRead} /> : <Loading label="Checking your test dollars…" />)}
            {firstOpen === 4 && dollarsRead.data && (
              <>
                <p>Test dollars are free to create. We make 100 and lock them (turn them into encrypted dollars) in two confirmations.</p>
                <ErrorNote text={dollars.error} />
                <button
                  className="btn seal"
                  type="button"
                  disabled={dollars.pending}
                  onClick={() =>
                    dollars.run(async () => {
                      const wrapped = sdk.createWrappedToken(A.token);
                      const amount = 100_000_000n;
                      setPhase("Making test dollars… confirm in your wallet");
                      await send({ address: A.usdc, abi: erc20Abi, functionName: "mint", args: [w.address!, amount] });
                      setPhase("Locking them… confirm in your wallet");
                      const s = await wrapped.shield(amount);
                      await pc.waitForTransactionReceipt({ hash: s.txHash, timeout: 180_000 });
                      setShielded(true);
                      await dollarsRead.refetch();
                    }, errorText).finally(() => setPhase(""))
                  }
                >
                  {dollars.pending ? phase || "Working…" : "Get test dollars"}
                </button>
                {dollars.pending && <div className="bar" />}
                <p className="small muted" style={{ margin: 0 }}>Test dollars in your wallet now: <ChainValue q={usdc}>{(v) => fmtUnits(v)}</ChainValue></p>
              </>
            )}
            {firstOpen === 5 && !m.data && (m.isError ? <ChainErrorBox q={m} /> : <Loading label="Looking for your till…" />)}
            {((firstOpen === 5 && m.data) || firstOpen === 6) && (
              <>
                <p>{firstOpen === 5 ? "Open a till: give your business a name." : "Your till is open. Create an invoice with your second account as the customer, and copy its link."}</p>
                <Link className="btn seal" href="/merchant">
                  {firstOpen === 5 ? "Open my till" : "Create an invoice"}
                </Link>
                <p className="small muted" style={{ margin: 0 }}>Come back to this page afterwards, the checklist updates by itself.</p>
              </>
            )}
            {firstOpen === 8 && (
              <>
                <p role="status">You unlocked it and it says <b>Paid</b>. All seven steps are done.</p>
                <Link className="btn seal" href="/merchant/books">
                  See it in Books
                </Link>
              </>
            )}
            {firstOpen === 7 && arrived && (
              <>
                <p role="status">Payment received. Unlock it on your Merchant page to confirm.</p>
                <Link className="btn seal" href="/merchant">
                  Open my Merchant page
                </Link>
                <p className="small muted" style={{ margin: 0 }}>Anyone can see that a payment arrived. Whether it was enough is locked, and only you and whoever paid can read it.</p>
              </>
            )}
            {firstOpen === 7 && !arrived && (
              <>
                <p>
                  Your invoice is live. Now play the customer: switch to a <b>second account</b> in your wallet (or another browser profile), open the link below, and pay. That wallet gets test dollars on the pay page too.
                </p>
                {link && (
                  <>
                    <input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Pay link" />
                    <Link className="btn seal" href={link.replace(origin, "")}>
                      Open the pay page
                    </Link>
                  </>
                )}
                <p className="small muted" style={{ margin: 0 }}>
                  Afterwards look at <Link href="/merchant/books">Books</Link>: the sale is there, and only your wallet can unlock the figure. Anyone else sees locked strips.
                </p>
              </>
            )}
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

/** The checklist and its actions: reads the chain, signs and encrypts, so it brings the full wallet and encryption stack. */
export default function TryFlow() {
  return (
    <ChainProviders>
      <TryInner />
    </ChainProviders>
  );
}
