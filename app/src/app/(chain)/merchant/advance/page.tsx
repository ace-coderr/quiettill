"use client";

import { useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { Gate } from "@/components/Wallet";
import { MerchantBar } from "@/components/MerchantBar";
import { Secret } from "@/components/Secret";
import { ChainError, ChainErrorBox, Empty, ErrorNote, KV, Loading, Pill, Receipt, StatusPill, PageFor, PageHead } from "@/components/ui";
import { mustRead, useAction, useEvents, usePc, useSend, useWallet } from "@/lib/hooks";
import { A, creditAbi, useActiveMerchant, useAdvance, useHandle, useRefreshAll, useTerms } from "@/lib/till";
import { ZERO_HANDLE, errorText, fmtUnits, parseUnits6, txUrl } from "@/lib/format";

const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%`;
const days = (s: number) => (s >= 86400 ? `${(s / 86400).toFixed(s % 86400 ? 1 : 0)} days` : s >= 3600 ? `${(s / 3600).toFixed(1)} hours` : `${s} seconds`);

/** 1h 02m 09s, 4m 03s, 12s: a live countdown that ticks every second. */
const clock = (secs: number) => {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const sec = secs % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s` : m > 0 ? `${m}m ${String(sec).padStart(2, "0")}s` : `${sec}s`;
};

function useNow() {
  const [n, setN] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setN(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return n;
}

function Advance() {
  const w = useWallet();
  const sdk = useZamaSDK();
  const send = useSend();
  const refresh = useRefreshAll();
  const m = useActiveMerchant(w.address);
  const id = m.active?.id;
  const terms = useTerms();
  const pc = usePc();
  // What the terms looked like when this page last showed them; compared again right before a draw.
  const shownTerms = useRef<string | null>(null);
  useEffect(() => {
    shownTerms.current = terms.data ? JSON.stringify(terms.data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : null;
  }, [terms.data]);
  const adv = useAdvance(id);
  const events = useEvents();
  const now = useNow();
  const limit = useHandle(A.credit, creditAbi, "limitOf", [id ?? 0n], id !== undefined);
  const approved = useHandle(A.credit, creditAbi, "approvedOf", [id ?? 0n], id !== undefined);
  const debt = useHandle(A.credit, creditAbi, "debtOf", [id ?? 0n], id !== undefined);
  const check = useAction();
  const draw = useAction();
  const cp = useAction();
  const close = useAction();
  const [amount, setAmount] = useState("");
  const [phase, setPhase] = useState("");

  if (m.isLoading || terms.isLoading || adv.isLoading) return <Loading label="Reading the lender's terms and your advance…" />;
  if (m.isError && !m.data) return <ChainErrorBox q={m} />;
  if (!m.active || id === undefined) return <Empty title="Open a till first">You need a till before you can borrow. <a href="/merchant">Open one</a>.</Empty>;

  if (!terms.data || !adv.data) return terms.isError || adv.isError ? <ChainErrorBox q={[terms, adv]} /> : <Loading label="Reading the lender's terms and your advance…" />;

  const t = terms.data;
  const a = adv.data;
  const active = a?.status === "OnSchedule" || a?.status === "Behind";
  const due = !!a && active && !a.pending && BigInt(now) >= a.nextCheckpointAt;
  const secondsLeft = a ? Number(a.nextCheckpointAt) - now : 0;
  const holdbacks = (events.data ?? []).filter((e) => e.name === "Holdback" && (e.args.merchantId as bigint) === id);
  const units = parseUnits6(amount);

  async function runCheckpoint() {
    await cp.run(async () => {
      setPhase("Opening the checkpoint…");
      await send({ address: A.credit, abi: creditAbi, functionName: "checkpoint", args: [id!] });
      const fresh = await mustRead(adv, "the progress check");
      setPhase("Asking the network to confirm the result…");
      const pub = await sdk.decryption.decryptPublicValues([fresh.pendingBehind, fresh.pendingRepaid]);
      const behind = Boolean(pub.clearValues[fresh.pendingBehind]);
      const repaid = Boolean(pub.clearValues[fresh.pendingRepaid]);
      setPhase("Recording the result…");
      await send({ address: A.credit, abi: creditAbi, functionName: "finalizeCheckpoint", args: [id!, behind, repaid, pub.decryptionProof as Hex] });
      await refresh();
    }, errorText);
    setPhase("");
  }

  return (
    <div className="stack">
      <MerchantBar merchants={m.merchants} active={m.active} choose={m.choose} />
      <div className="grid2">
        <Receipt title="The lender's terms" tag="public">
          {!t?.posted ? (
            <p className="muted">The lender has not posted terms yet, so advances are not open.</p>
          ) : (
            <>
              <KV k="You can borrow up to" hint="Share of your recent credit sales">{pct(t.rateBps)}</KV>
              <KV k="Looking back over" hint="Days of sales counted">{t.windowPeriods} days</KV>
              <KV k="Biggest advance">{fmtUnits(t.cap)} cUSDC</KV>
              <KV k="You pay back" hint="Total owed compared with what you take">{pct(t.factorBps)}</KV>
              <KV k="Taken from each sale" hint="Repays the advance automatically">{pct(t.holdbackBps)}</KV>
              <KV k="Progress check every" hint="Public: on schedule or behind">{days(t.checkpointLength)}</KV>
              <KV k="Checks in the term">{t.termCheckpoints}</KV>
              <KV k="Least to repay per check">{fmtUnits(t.minRepayment)} cUSDC</KV>
              <KV k="Different customers needed" hint="So a lender knows it is not one buyer">{t.minDistinctPayers}</KV>
            </>
          )}
        </Receipt>

        <Receipt title="Your advance" tag={a ? `#${String(id)}` : ""}>
          <KV k="Status" hint="The lender sees this and nothing else">
            {a ? <StatusPill status={a.status} /> : "…"}
          </KV>
          {active && a && (
            <>
              <KV k="Debt left" hint="What you still owe, hidden from the lender">
                <Secret read={debt} handle={debt.data} contract={A.credit} who="you" />
              </KV>
              <KV k="Next progress check">
                {a.pending ? <Pill tone="seal" pulse>Being confirmed</Pill> : due ? <Pill tone="warn" pulse>Due now</Pill> : <span className="mono">in {clock(Math.max(0, secondsLeft))}</span>}
              </KV>
              <KV k="Checks done">
                <span className="mono">{a.checkpointIndex} of {a.termCheckpoints}</span>
              </KV>
            </>
          )}
          {a?.status === "Repaid" && <p className="callout ok">This advance is repaid. You can borrow again.</p>}
          {a?.status === "Default" && <p className="callout bad">This advance defaulted, so this till cannot borrow again. Another till can.</p>}
        </Receipt>
      </div>

      {t?.posted && !active && a?.status !== "Default" && (
        <div className="grid2">
          <div className="plain stack">
            <h3>1. See what you can borrow</h3>
            <p className="muted">We work this out privately from your own sales. Only you can read the answer.</p>
            <ErrorNote text={check.error} />
            <button
              className="btn"
              type="button"
              disabled={check.pending}
              onClick={() =>
                check.run(async () => {
                  await send({ address: A.credit, abi: creditAbi, functionName: "previewLimit", args: [id] });
                  await limit.refetch();
                }, errorText)
              }
            >
              {check.pending ? "Working it out…" : "Check what I can borrow"}
            </button>
            {limit.data && limit.data !== ZERO_HANDLE && (
              <div className="callout">
                <p style={{ margin: 0 }}>
                  You can borrow up to: <Secret read={limit} handle={limit.data} contract={A.credit} who="you" align="left" big />
                </p>
              </div>
            )}
          </div>
          <div className="plain stack">
            <h3>2. Ask for an advance</h3>
            <label className="field">
              Amount (test dollars)
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="60" aria-invalid={amount !== "" && units === undefined} />
              <span className="hint">Locked before it is sent. If it is above your limit, you simply get nothing and can close it at once.</span>
            </label>
            <ErrorNote text={draw.error} />
            <button
              className="btn seal"
              type="button"
              disabled={draw.pending || !units || units === 0n}
              onClick={() =>
                draw.run(async () => {
                  // The lender can change the terms at any time. Compare them with what this page showed, right before sending.
                  setPhase("Checking the terms…");
                  const now = (await pc.readContract({ address: A.credit, abi: creditAbi, functionName: "termsOf" })) as unknown;
                  if (shownTerms.current && JSON.stringify(now, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) !== shownTerms.current) {
                    await refresh();
                    throw new Error("The lender changed the terms while this page was open. Look at the new terms on this page, then ask again.");
                  }
                  setPhase("Locking the amount… a few seconds");
                  const enc = await sdk.encrypt({ values: [{ value: units!, type: "euint64" }], contractAddress: A.credit, userAddress: w.address! });
                  setPhase("Confirm in your wallet…");
                  await send({ address: A.credit, abi: creditAbi, functionName: "requestDraw", args: [id, enc.encryptedValues[0] as Hex, enc.inputProof as Hex] });
                  setAmount("");
                  await refresh();
                }, errorText).finally(() => setPhase(""))
              }
            >
              {draw.pending ? phase || "Working…" : "Request advance"}
            </button>
            {draw.pending && <div className="bar" />}
          </div>
        </div>
      )}

      {active && a && (
        <div className="grid2">
          <div className="plain stack">
            <h3>What you received</h3>
            <KV k="Paid out to you">
              <Secret read={approved} handle={approved.data} contract={A.credit} who="you and the lender" />
            </KV>
            <KV k="Your limit at the time">
              <Secret read={limit} handle={limit.data} contract={A.credit} who="you" />
            </KV>
            <h3 style={{ marginTop: 12 }}>Repaid from your sales</h3>
            {!events.data ? (
              <p className="small">{events.isError ? <ChainError q={events} /> : "Reading the chain…"}</p>
            ) : holdbacks.length === 0 ? (
              <p className="muted small">Nothing yet. A share of each sale will show up here.</p>
            ) : (
              [...holdbacks].reverse().map((e) => (
                <KV key={`${e.txHash}${e.logIndex}`} k={<a href={txUrl(e.txHash)} target="_blank" rel="noreferrer">Block {e.blockNumber}</a>}>
                  <Secret handle={e.args.holdbackHandle as Hex} contract={A.credit} who="you" />
                </KV>
              ))
            )}
          </div>
          <div className="plain stack">
            <h3>Progress check</h3>
            <p className="muted">Every {days(a.checkpointLength)} anyone can run the check, and the button stays off until it is due. It reveals only whether you are on schedule, never an amount.</p>
            <ErrorNote text={cp.error} />
            <button className="btn" type="button" disabled={!due || cp.pending} onClick={runCheckpoint}>
              {cp.pending ? phase || "Working…" : due ? "Run the check" : a.pending ? "Check in progress" : `Not due yet · in ${clock(Math.max(0, secondsLeft))}`}
            </button>
            {cp.pending && <div className="bar" />}
            <hr className="divider" />
            <h3>Finished early?</h3>
            <p className="muted">If your debt is zero (you repaid it, or an oversized request resolved to nothing), close it now instead of waiting for the next check.</p>
            <ErrorNote text={close.error} />
            <button
              className="btn ghost"
              type="button"
              disabled={close.pending}
              onClick={() =>
                close.run(async () => {
                  setPhase("Asking to close…");
                  let h = a.pendingClose;
                  if (h === ZERO_HANDLE) {
                    await send({ address: A.credit, abi: creditAbi, functionName: "requestClose", args: [id] });
                    h = (await mustRead(adv, "your close request")).pendingClose;
                  }
                  setPhase("Confirming your debt is zero…");
                  const pub = await sdk.decryption.decryptPublicValues([h]);
                  const isZero = Boolean(pub.clearValues[h]);
                  if (!isZero) throw new Error("Your debt is not zero yet, so this advance cannot be closed early.");
                  await send({ address: A.credit, abi: creditAbi, functionName: "closeZeroAdvance", args: [id, isZero, pub.decryptionProof as Hex] });
                  await refresh();
                }, errorText).finally(() => setPhase(""))
              }
            >
              {close.pending ? phase || "Working…" : "Close this advance"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdvancePage() {
  return (
    <div className="wrap page">
      <PageHead eyebrow="Merchant · Advance" title="Borrow against your sales" lede={<>The lender sets the terms in the open. Your sales and your debt stay with you.</>}>Borrow against your card sales: see the lender's terms, find out your limit in private, take an advance and watch it get repaid from sales.</PageHead>
      <Gate>
        <Advance />
      </Gate>
    </div>
  );
}
