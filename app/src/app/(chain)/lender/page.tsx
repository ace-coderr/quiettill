"use client";

import { useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import type { Address, Hex } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { Gate } from "@/components/Wallet";
import { Secret } from "@/components/Secret";
import { ChainErrorBox, ChainValue, Empty, ErrorNote, KV, Loading, Receipt, StatusPill, PageFor, PageHead } from "@/components/ui";
import { mustRead, useAction, useEvents, usePc, useSend, useWallet, erc20Abi } from "@/lib/hooks";
import { A, creditAbi, escrowAbi, merchantsFrom, useAdvance, useBuckets, useHandle, useRefreshAll, useTerms, type MerchantInfo } from "@/lib/till";
import { bscTestnet } from "@/lib/chain";
import { ZERO_HANDLE, errorText, fmtUnits, parseUnits6, shortAddr } from "@/lib/format";
import { planLock } from "@/lib/lock-step";

function MerchantRow({ m }: { m: MerchantInfo }) {
  const adv = useAdvance(m.id);
  const buckets = useBuckets(m.id, 1);
  const debt = useHandle(A.credit, creditAbi, "debtOf", [m.id]);
  const gross = buckets.data && (buckets.data[0]?.gross ?? ZERO_HANDLE);
  return (
    <tr>
      <td>
        <b>{m.name}</b> <span className="muted mono">#{String(m.id)}</span>
      </td>
      <td>
        <ChainValue q={adv}>{(a) => <StatusPill status={a.status} />}</ChainValue>
      </td>
      <td>
        <Secret read={buckets.read} handle={gross} contract={A.books} who={m.name} align="left" />
      </td>
      <td>
        <Secret read={debt} handle={debt.data} contract={A.credit} who={m.name} align="left" />
      </td>
    </tr>
  );
}

const NUM = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : undefined);

function TermsForm() {
  const send = useSend();
  const act = useAction();
  const refresh = useRefreshAll();
  const cur = useTerms();
  const [f, setF] = useState({ rate: "50", factor: "110", holdback: "20", window: "3", term: "2", payers: "2", cpLen: "120", cap: "100", minRep: "5" });
  useEffect(() => {
    const t = cur.data;
    if (t?.posted)
      setF({ rate: String(t.rateBps / 100), factor: String(t.factorBps / 100), holdback: String(t.holdbackBps / 100), window: String(t.windowPeriods), term: String(t.termCheckpoints), payers: String(t.minDistinctPayers), cpLen: String(t.checkpointLength), cap: fmtUnits(t.cap), minRep: fmtUnits(t.minRepayment) });
  }, [cur.data]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const pctBps = (s: string) => (/^\d+(\.\d{1,2})?$/.test(s.trim()) ? Math.round(Number(s) * 100) : undefined);
  const parsed = {
    rateBps: pctBps(f.rate), factorBps: pctBps(f.factor), holdbackBps: pctBps(f.holdback), windowPeriods: NUM(f.window), termCheckpoints: NUM(f.term),
    minDistinctPayers: NUM(f.payers), checkpointLength: NUM(f.cpLen), cap: parseUnits6(f.cap), minRepayment: parseUnits6(f.minRep),
  };
  const ok = Object.values(parsed).every((v) => v !== undefined) && (parsed.factorBps ?? 0) >= 10000 && (parsed.windowPeriods ?? 0) >= 1 && (parsed.windowPeriods ?? 0) <= 8;
  const field = (k: keyof typeof f, label: string, hint?: string) => (
    <label className="field">
      {label}
      <input className="input" value={f[k]} onChange={set(k)} inputMode="decimal" />
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
  return (
    <Receipt title="Advance terms" tag="public">
      <div className="stack">
        <div className="grid2" style={{ gap: 14 }}>
          {field("rate", "Advance size, % of credit sales")}
          {field("factor", "Repay %, at least 100", "110 means 10% fee")}
          {field("holdback", "Taken from each sale, %")}
          {field("window", "Days of sales counted, 1 to 8")}
          {field("term", "Number of progress checks")}
          {field("cpLen", "Seconds between checks")}
          {field("payers", "Different customers needed")}
          {field("cap", "Biggest advance (cUSDC)")}
          {field("minRep", "Least repaid per check (cUSDC)")}
        </div>
        <ErrorNote text={act.error} />
        <button
          className="btn seal"
          disabled={!ok || act.pending}
          type="button"
          onClick={() =>
            act.run(async () => {
              const p = parsed;
              await send({
                address: A.credit,
                abi: creditAbi,
                functionName: "postTerms",
                args: [{ rateBps: p.rateBps!, factorBps: p.factorBps!, holdbackBps: p.holdbackBps!, windowPeriods: p.windowPeriods!, termCheckpoints: p.termCheckpoints!, minDistinctPayers: p.minDistinctPayers!, checkpointLength: p.checkpointLength!, cap: p.cap!, minRepayment: p.minRepayment!, posted: true }],
              });
              await refresh();
            }, errorText)
          }
        >
          {act.pending ? "Posting…" : cur.data?.posted ? "Update terms" : "Post terms"}
        </button>
      </div>
    </Receipt>
  );
}

function Liquidity() {
  const w = useWallet();
  const sdk = useZamaSDK();
  const pc = usePc();
  const send = useSend();
  const act = useAction();
  const wd = useAction();
  const refresh = useRefreshAll();
  const total = useHandle(A.credit, creditAbi, "depositedTotal", []);
  const free = useHandle(A.credit, creditAbi, "freeLiquidity", []);
  const [amount, setAmount] = useState("");
  const [out, setOut] = useState("");
  const [phase, setPhase] = useState("");
  const usdc = useReadContract({ address: A.usdc, abi: erc20Abi, functionName: "balanceOf", args: [w.address!], chainId: bscTestnet.id, query: { enabled: !!w.address } });
  const units = parseUnits6(amount);
  const outUnits = parseUnits6(out);
  return (
    <Receipt title="Liquidity" tag="lender only">
      <KV k="Total you have put in" hint="Only you can read this">
        <Secret read={total} handle={total.data} contract={A.credit} who="you (the lender)" />
      </KV>
      <KV k="Not lent out right now" hint="What you can withdraw">
        <Secret read={free} handle={free.data} contract={A.credit} who="you (the lender)" />
      </KV>
      <hr className="divider" />
      <div className="stack">
        <label className="field">
          Add liquidity (test dollars)
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100" />
          <span className="hint">If you are short of locked dollars we lock a round amount, because locking is public, then send your exact figure to the pool. Test dollars in your wallet: <ChainValue q={usdc}>{(v) => fmtUnits(v)}</ChainValue></span>
        </label>
        <ErrorNote text={act.error} />
        <button
          className="btn seal"
          type="button"
          disabled={!units || act.pending}
          onClick={() =>
            act.run(async () => {
              const wrapped = sdk.createWrappedToken(A.token);
              // Minting and locking are public, so both use a round step, never the figure typed here.
              setPhase("Checking your balances…");
              const handle = await wrapped.confidentialBalanceOf(w.address!);
              const locked = handle === ZERO_HANDLE ? 0n : await wrapped.balanceOf(w.address!);
              if (units! > locked) {
                const { lock, mint } = planLock(units!, locked, await mustRead(usdc, "your test dollars"));
                if (mint > 0n) {
                  setPhase("Getting test dollars…");
                  await send({ address: A.usdc, abi: erc20Abi, functionName: "mint", args: [w.address!, mint] });
                }
                setPhase(`Locking ${fmtUnits(lock)}, a round amount…`);
                const s = await wrapped.shield(lock);
                await pc.waitForTransactionReceipt({ hash: s.txHash, timeout: 180_000 });
              }
              setPhase("Sending to the pool…");
              const d = await wrapped.confidentialTransferAndCall(A.credit, units!, "0x");
              await pc.waitForTransactionReceipt({ hash: d.txHash, timeout: 180_000 });
              setAmount("");
              await refresh();
            }, errorText).finally(() => setPhase(""))
          }
        >
          {act.pending ? phase || "Working…" : "Add liquidity"}
        </button>
        {act.pending && <div className="bar" />}
        <hr className="divider" />
        <label className="field">
          Withdraw what is not lent out
          <input className="input" inputMode="decimal" value={out} onChange={(e) => setOut(e.target.value)} placeholder="40" />
          <span className="hint">Asking for more than is free just withdraws what is free. Money lent to merchants never moves.</span>
        </label>
        <ErrorNote text={wd.error} />
        <button
          className="btn"
          type="button"
          disabled={!outUnits || wd.pending}
          onClick={() =>
            wd.run(async () => {
              const enc = await sdk.encrypt({ values: [{ value: outUnits!, type: "euint64" }], contractAddress: A.credit, userAddress: w.address! });
              await send({ address: A.credit, abi: creditAbi, functionName: "withdrawUnused", args: [enc.encryptedValues[0] as Hex, enc.inputProof as Hex] });
              setOut("");
              await refresh();
            }, errorText)
          }
        >
          {wd.pending ? "Withdrawing…" : "Withdraw"}
        </button>
      </div>
    </Receipt>
  );
}

function Settlement() {
  const send = useSend();
  const act = useAction();
  const refresh = useRefreshAll();
  const pc = usePc();
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  const epoch = useReadContract({ address: A.escrow, abi: escrowAbi, functionName: "epoch", chainId: bscTestnet.id, query: { refetchInterval: 15_000 } });
  const last = useReadContract({ address: A.escrow, abi: escrowAbi, functionName: "lastSettledAt", chainId: bscTestnet.id, query: { refetchInterval: 15_000 } });
  const win = useReadContract({ address: A.escrow, abi: escrowAbi, functionName: "SETTLEMENT_WINDOW", chainId: bscTestnet.id });
  const prev = epoch.data !== undefined && epoch.data > 0n ? epoch.data - 1n : undefined;
  const settled = useHandle(A.escrow, escrowAbi, "settledAmount", [prev ?? 0n], prev !== undefined);
  const pooled = useHandle(A.escrow, escrowAbi, "pooledOf", [epoch.data ?? 0n], epoch.data !== undefined);
  const readyAt = last.data !== undefined && win.data !== undefined ? Number(last.data) + Number(win.data) : 0;
  const wait = Math.max(0, readyAt - now);
  void pc;
  return (
    <Receipt title="Repayments" tag="pooled">
      <p className="muted small">Repayments from all merchants are pooled and sent to you together, so you never see one merchant&apos;s repayment on its own.</p>
      <KV k="Collecting now" hint="Everyone&apos;s repayments added together">
        <Secret read={epoch.isError ? epoch : pooled} handle={pooled.data} contract={A.escrow} who="you (the lender)" />
      </KV>
      <KV k="Last payout to you">
        <Secret read={epoch.isError ? epoch : settled} handle={epoch.data === 0n ? ZERO_HANDLE : settled.data} contract={A.escrow} who="you (the lender)" />
      </KV>
      <ErrorNote text={act.error} />
      <button
        className="btn"
        type="button"
        disabled={act.pending || wait > 0}
        onClick={() =>
          act.run(async () => {
            await send({ address: A.escrow, abi: escrowAbi, functionName: "settle" });
            await refresh();
          }, errorText)
        }
        style={{ marginTop: 12 }}
      >
        {act.pending ? "Settling…" : wait > 0 ? `Next payout in ${wait}s` : "Pay out now"}
      </button>
    </Receipt>
  );
}

function Console() {
  const w = useWallet();
  const ev = useEvents();
  const lender = useReadContract({ address: A.credit, abi: creditAbi, functionName: "lender", chainId: bscTestnet.id });
  const terms = useTerms();
  const merchants = merchantsFrom(ev.data);
  const isLender = !!w.address && !!lender.data && (lender.data as Address).toLowerCase() === w.address.toLowerCase();
  if (!lender.data) return lender.isError ? <ChainErrorBox q={lender} /> : <Loading label="Checking the lender account…" />;
  return (
    <div className="stack">
      {!isLender && (
        <div className="callout warn">
          <p>
            <b>You are not the lender.</b> This pool belongs to <span className="mono">{shortAddr(lender.data as string)}</span>. You can see the public terms and merchant statuses, but the controls and amounts below are locked to the lender.
          </p>
        </div>
      )}
      {isLender && (
        <div className="grid2">
          <TermsForm />
          <Liquidity />
        </div>
      )}
      {!isLender && terms.data?.posted && <div className="plain"><b>Terms in force:</b> advances up to {terms.data.rateBps / 100}% of credit sales, repay {terms.data.factorBps / 100}%, {terms.data.holdbackBps / 100}% taken from each sale.</div>}
      {isLender && <Settlement />}
      <div className="plain stack">
        <h3>Merchants</h3>
        <p className="muted small">You see a status for each one. Their sales and their debt stay as dark strips, because they are not yours to read.</p>
        {!ev.data ? (
          ev.isError ? <ChainErrorBox q={ev} /> : <Loading label="Loading merchants…" />
        ) : merchants.length === 0 ? (
          <Empty title="No merchants yet">When a merchant opens a till it appears here.</Empty>
        ) : (
          <div className="tablewrap">
            <table className="t">
              <thead>
                <tr>
                  <th>Merchant</th>
                  <th>Status</th>
                  <th>Latest day&apos;s sales</th>
                  <th>Debt</th>
                </tr>
              </thead>
              <tbody>
                {merchants.map((m) => (
                  <MerchantRow key={String(m.id)} m={m} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function LenderPage() {
  return (
    <div className="wrap page">
      <PageHead eyebrow="Lender console" title="Lend without looking" lede={<>Fund the pool, set the terms, and watch one thing: whether each merchant is on schedule.</>}>Fund the pool, set the advance terms in the open, and follow whether each borrower is on schedule without reading their sales.</PageHead>
      <Gate>
        <Console />
      </Gate>
    </div>
  );
}
