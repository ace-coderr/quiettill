"use client";

import { use, useState } from "react";
import { useReadContract } from "wagmi";
import { decodeEventLog, encodeAbiParameters, zeroAddress, type Hex } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { Gate } from "@/components/Wallet";
import { Cipher, Secret } from "@/components/Secret";
import { ChainErrorBox, ChainValue, ErrorNote, KV, Loading, PageHead, Receipt, Steps } from "@/components/ui";
import { Clerk } from "@/components/Clerk";
import { useHow } from "@/components/HowDrawer";
import { mustRead, useWallet, useSend, usePc, erc20Abi } from "@/lib/hooks";
import { useReveal } from "@/lib/reveal";
import { planLock } from "@/lib/lock-step";
import { A, routerAbi, useInvoice, useMerchantPublic } from "@/lib/till";
import { bscTestnet } from "@/lib/chain";
import { ZERO_HANDLE, errorText, fmtUnits, parseUnits6, shortAddr, txUrl } from "@/lib/format";

type StepKey = "unlock" | "dollars" | "lock" | "pay" | "confirm";
type StepState = "todo" | "now" | "done" | "fail";

const ORDER: StepKey[] = ["unlock", "dollars", "lock", "pay", "confirm"];
const TITLES: Record<StepKey, [string, string]> = {
  unlock: ["See what you owe", "Your wallet signs once to show you the amount."],
  dollars: ["Get test dollars", "Free test money, only if you do not have enough."],
  lock: ["Lock your dollars", "Turns test dollars into private ones. Two quick approvals."],
  pay: ["Pay the invoice", "One approval. The payment shows no amount on the chain."],
  confirm: ["Check the result", "Read the receipt only you and the merchant can open."],
};

export default function PayPage({ params }: { params: Promise<{ merchantId: string; invoiceId: string }> }) {
  const p = use(params);
  const parsed = /^\d{1,12}$/.test(p.merchantId) && /^\d{1,12}$/.test(p.invoiceId) && p.merchantId !== "0" && p.invoiceId !== "0";
  if (!parsed) {
    return (
      <div className="wrap page">
        <div className="pay-shell">
          <ErrorNote text="This pay link looks wrong. Ask the merchant to send it again." />
        </div>
      </div>
    );
  }
  return <Pay merchantId={BigInt(p.merchantId)} invoiceId={BigInt(p.invoiceId)} />;
}

function Pay({ merchantId, invoiceId }: { merchantId: bigint; invoiceId: bigint }) {
  const w = useWallet();
  const pc = usePc();
  const sdk = useZamaSDK();
  const send = useSend();
  const { reveal } = useReveal();
  const how = useHow();
  const merchant = useMerchantPublic(merchantId);
  const inv = useInvoice(merchantId, invoiceId);
  const [states, setStates] = useState<Record<StepKey, StepState>>({ unlock: "todo", dollars: "todo", lock: "todo", pay: "todo", confirm: "todo" });
  const [detail, setDetail] = useState<Partial<Record<StepKey, string>>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<Hex | null>(null);
  const [outcome, setOutcome] = useState<"paid" | "refunded" | "already" | null>(null);
  const [owed, setOwed] = useState<bigint | null>(null);
  const [typed, setTyped] = useState("");
  const [sure, setSure] = useState(false);

  const usdc = useReadContract({ address: A.usdc, abi: erc20Abi, functionName: "balanceOf", args: [w.address!], chainId: bscTestnet.id, query: { enabled: !!w.address, refetchInterval: 12_000 } });

  const mark = (k: StepKey, s: StepState, d?: string) => {
    setStates((x) => ({ ...x, [k]: s }));
    if (d !== undefined) setDetail((x) => ({ ...x, [k]: d }));
  };

  const data = inv.data;
  const open = !!data?.exists && data.payer === zeroAddress;
  const hashAmount = typeof window === "undefined" ? undefined : new URLSearchParams(window.location.hash.slice(1)).get("amount");
  const openAmount = parseUnits6(typed || hashAmount || "");
  // The amount of an open invoice comes from the link or from what was typed, not from the chain, and an overpayment is not refunded.
  const bigOpen = open && openAmount !== undefined && openAmount > 500_000_000n;
  const wrongPayer = !!(w.address && data?.exists && !open && data.payer.toLowerCase() !== w.address.toLowerCase());
  const mintOnly = async () => {
    setError(null);
    try {
      await send({ address: A.usdc, abi: erc20Abi, functionName: "mint", args: [w.address!, 100_000_000n] });
      await usdc.refetch();
    } catch (e) {
      setError(errorText(e));
    }
  };

  async function go() {
    if (!w.address || !data) return;
    setRunning(true);
    setError(null);
    setOutcome(null);
    let current: StepKey = "unlock";
    try {
      // 1. read the amount and the paid flag with a single signature
      current = "unlock";
      let amount: bigint | undefined;
      let first: Record<string, unknown> = {};
      if (open) {
        // An open invoice cannot be read by the customer: the merchant shares the amount in the link.
        amount = openAmount;
        if (amount === undefined || amount === 0n) throw new Error("Enter the amount the merchant asked for.");
        if (bigOpen && !sure) throw new Error("That is a large amount. Tick the box to confirm you checked it with the merchant.");
      } else {
        mark("unlock", "now", "Waiting for your wallet…");
        first = await reveal([
          { handle: data.amount, contract: A.router },
          { handle: data.paid, contract: A.router },
        ]);
        amount = first[data.amount] as bigint | undefined;
        if (amount === undefined) throw new Error("Could not read the invoice amount. Is this invoice for your wallet?");
      }
      setOwed(amount);
      mark("unlock", "done", open ? `Paying ${fmtUnits(amount)} cUSDC` : `You owe ${fmtUnits(amount)} cUSDC`);
      if (first[data.paid] === true) {
        setOutcome("already");
        ORDER.slice(1).forEach((k) => mark(k, "done"));
        return;
      }

      const wrapped = sdk.createWrappedToken(A.token);

      // 2. how much locked money do you already have?
      current = "dollars";
      mark("dollars", "now", "Checking your balances…");
      // An empty handle means this wallet never held locked dollars. Any other failure stops here: guessing zero would lock more money.
      const locked = await wrapped.confidentialBalanceOf(w.address);
      const confidential = locked === ZERO_HANDLE ? 0n : await wrapped.balanceOf(w.address);
      if (amount > confidential) {
        // Minting and locking are public, so both use a round step, never the shortfall.
        const { lock, mint } = planLock(amount, confidential, await mustRead(usdc, "your test dollars"));
        if (mint > 0n) {
          mark("dollars", "now", `Getting ${fmtUnits(mint)} test dollars…`);
          await send({ address: A.usdc, abi: erc20Abi, functionName: "mint", args: [w.address, mint] });
        }
        mark("dollars", "done", mint > 0n ? "Test dollars received" : "You already have enough");

        // 3. shield
        current = "lock";
        const why = `Locking ${fmtUnits(lock)}, a round amount, so the exact price does not show. The rest stays yours.`;
        mark("lock", "now", why);
        const shielded = await wrapped.shield(lock);
        await pc.waitForTransactionReceipt({ hash: shielded.txHash, timeout: 180_000 });
        mark("lock", "done", why);
      } else {
        mark("dollars", "done", "You already have enough locked dollars");
        mark("lock", "done", "Nothing to lock");
      }

      // 4. pay
      current = "pay";
      mark("pay", "now", "Approve in your wallet…");
      const data32 = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [merchantId, invoiceId]);
      const sent = await wrapped.confidentialTransferAndCall(A.router, amount, data32);
      setTxHash(sent.txHash);
      mark("pay", "now", "Waiting for the chain…");
      const rc = await pc.waitForTransactionReceipt({ hash: sent.txHash, timeout: 180_000 });
      if (rc.status !== "success") throw new Error("The payment transaction failed on the chain.");
      mark("pay", "done", "Sent");

      // 5. read the paid flag
      current = "confirm";
      mark("confirm", "now", "Unlocking the receipt…");
      let resultHandle: Hex | undefined;
      for (const l of rc.logs) {
        try {
          const d = decodeEventLog({ abi: routerAbi, data: l.data, topics: l.topics });
          if (d.eventName === "InvoicePaid" && d.args.invoiceId === invoiceId && d.args.merchantId === merchantId) resultHandle = d.args.paidHandle as Hex;
        } catch {
          /* log from another contract */
        }
      }
      if (!resultHandle) throw new Error("Could not find the receipt of this payment.");
      const after = await reveal([{ handle: resultHandle, contract: A.router }]);
      const ok = after[resultHandle];
      if (ok === undefined) throw new Error("Could not read the result. Press Pay again to check.");
      mark("confirm", ok ? "done" : "fail", ok ? "Paid in full" : "The amount was too low");
      setOutcome(ok ? "paid" : "refunded");
    } catch (e) {
      mark(current, "fail");
      setError(errorText(e));
    } finally {
      setRunning(false);
    }
  }

  const stepItems = ORDER.map((k) => ({ title: TITLES[k][0], detail: detail[k] ?? (states[k] === "todo" ? TITLES[k][1] : undefined), state: states[k] }));
  const started = Object.values(states).some((s) => s !== "todo");

  return (
    <div className="wrap page">
      <PageHead eyebrow="Customer · Pay" title="Pay this invoice" lede={<>The payment is locked before it leaves your device. The chain, and everyone watching it, sees a locked number for it.</>}>
        Pay one invoice a merchant sent you, from your wallet, without putting the price on the chain.
      </PageHead>
      <div className="pay-shell stack">
        <Receipt title={`Invoice #${invoiceId}`} tag={merchant.data ? merchant.data.name : "…"}>
          {!data || !merchant.data ? (
            (inv.isError && !data) || (merchant.isError && !merchant.data) ? <ChainErrorBox q={[inv, merchant]} /> : <Loading label="Looking up this invoice…" />
          ) : !data.exists ? (
            <ErrorNote text="We could not find this invoice. Check the link with the merchant." />
          ) : (
            <>
              <div className="pay-amount">
                <p className="muted small" style={{ margin: 0 }}>
                  {merchant.data?.name} is asking for
                </p>
                {owed !== null ? (
                  <div className="figure big line" aria-live="polite">
                    {fmtUnits(owed)} cUSDC
                  </div>
                ) : open ? (
                  hashAmount && openAmount !== undefined ? (
                    <div className="figure big line">{fmtUnits(openAmount)} cUSDC</div>
                  ) : (
                    <label className="field" style={{ textAlign: "left", marginTop: 8 }}>
                      Amount the merchant asked for
                      <input className="input" inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="25.00" />
                    </label>
                  )
                ) : (
                  <div style={{ marginTop: 8 }}>
                    <Cipher handle={data.amount} />
                    <p className="small muted" style={{ marginTop: 6 }}>
                      The amount is hidden from everyone but you and {merchant.data?.name}.
                    </p>
                  </div>
                )}
              </div>
              <KV k="Invoice for" hint={open ? "Anyone can pay it, with or without this link" : "Only this wallet can pay it"}>
                <span className="mono">{open ? "Anyone" : shortAddr(data.payer)}</span>
              </KV>
              {!open && (
                <KV k="Paid yet?" hint="Only you and the merchant can read this">
                  {outcome === "paid" || outcome === "already" ? <span className="pill ok"><i />Yes</span> : <Secret read={inv} handle={data.paid} contract={A.router} kind="bool" labels={["Paid", "Not yet"]} who="you and the merchant" />}
                </KV>
              )}
            </>
          )}
        </Receipt>

        {data?.exists && (
          <Gate>
            {wrongPayer ? (
              <div className="callout warn stack">
                <p>
                  <b>This invoice is for a different wallet.</b> It was made for <span className="mono">{shortAddr(data!.payer)}</span>, and you are connected as <span className="mono">{shortAddr(w.address!)}</span>. Switch accounts in your wallet to pay it.
                </p>
              </div>
            ) : (
              <div className="plain stack">
                {outcome === "paid" && (
                  <div style={{ textAlign: "center" }}>
                    <span className="row" style={{ justifyContent: "center" }}><Clerk size={56} mood="happy" /><span className="stamp ok">Paid</span></span>
                    <p style={{ marginTop: 14 }}>Done. {merchant.data?.name} has your payment.</p>
                  </div>
                )}
                {outcome === "already" && (
                  <div style={{ textAlign: "center" }}>
                    <span className="stamp ok">Already paid</span>
                    <p style={{ marginTop: 14 }}>This invoice was paid earlier. Nothing more to do.</p>
                  </div>
                )}
                {outcome === "refunded" && (
                  <div className="stack">
                    <div style={{ textAlign: "center" }}>
                      <span className="stamp bad">Refunded</span>
                    </div>
                    <p>
                      The payment was lower than the invoice, so it was sent straight back to you and the invoice stays open. Nothing was taken. Press <b>Pay</b> again to retry.
                    </p>
                  </div>
                )}
                {open && (
                  <p className="small muted" style={{ margin: 0 }}>
                    This invoice is open: anyone can try to pay it, so someone determined could work out the amount. The amount shown comes from the link and your wallet cannot check it against the chain. Pay only what the merchant told you: anything above the invoice is not sent back.
                  </p>
                )}
                {bigOpen && (
                  <label className="row small" style={{ gap: 8, alignItems: "flex-start" }}>
                    <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
                    <span>I checked this large amount ({fmtUnits(openAmount!)} cUSDC) with the merchant.</span>
                  </label>
                )}
                {started && <Steps items={stepItems} />}
                {running && <div className="bar" />}
                <ErrorNote text={error} />
                {outcome !== "paid" && outcome !== "already" && (
                  <button className="btn seal block" disabled={running} onClick={go} type="button">
                    {running ? "Working…" : started && error ? "Try again" : "Pay this invoice"}
                  </button>
                )}
                {txHash && (
                  <p className="small">
                    <a href={txUrl(txHash)} target="_blank" rel="noreferrer">
                      See the payment on BscScan
                    </a>{" "}
                    <span className="muted">(you will see locked data, not the amount)</span>
                  </p>
                )}
                <div className="row small muted" style={{ justifyContent: "space-between" }}>
                  <span>
                    Test dollars in your wallet: <b className="mono"><ChainValue q={usdc}>{(v) => fmtUnits(v)}</ChainValue></b>
                  </span>
                  <button className="link" type="button" onClick={mintOnly}>
                    Get test dollars
                  </button>
                </div>
              </div>
            )}
          </Gate>
        )}
        <p className="small muted" style={{ textAlign: "center" }}>
          <button className="link" onClick={how.open} type="button">
            How does this stay private?
          </button>
        </p>
      </div>
    </div>
  );
}

