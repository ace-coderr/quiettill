"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { Cipher, PrintOut, formatClear } from "@/components/Secret";
import { PageFor, Pill, Receipt, StatusPill } from "@/components/ui";
import { usePc } from "@/lib/hooks";
import { A } from "@/lib/till";
import { booksAbi, creditAbi, routerAbi } from "@/lib/abi";
import { txUrl } from "@/lib/format";
import type { StatusName } from "@/lib/format";
import data from "@/lib/tour-data.json";

type Seat = { value: string | null; refused?: string };
interface TourStep {
  key: string;
  title: string;
  explain: string;
  kind: "usdc" | "bool";
  contract: "books" | "router" | "credit";
  handle: Hex;
  read: { contract: "books" | "router" | "credit"; fn: string; args: string[]; pick?: number };
  tx: Hex;
  txLabel: string;
  merchant: Seat;
  lender: Seat;
}
interface TourTill {
  id: number;
  name: string;
  story: string;
  status: string;
  checksDone: number;
  checksInTerm: number;
  lastCheckTx: Hex | null;
  steps: TourStep[];
}

const TILLS = data.tills as unknown as TourTill[];
const ABIS = { books: booksAbi, router: routerAbi, credit: creditAbi } as const;
const ADDR = { books: A.books, router: A.router, credit: A.credit } as const;
/** The steps that carry the story, per till. The data holds more; the tour keeps it short. */
const PICK: Record<number, string[]> = { 5: ["invoice", "books", "limit", "approved", "debt", "holdback"], 2: ["approved", "debt"], 4: ["approved", "debt"] };

interface Flat {
  till: TourTill;
  step: TourStep;
  n: number;
}
const FLAT: Flat[] = TILLS.flatMap((t) => (PICK[t.id] ?? []).map((k) => t.steps.find((s) => s.key === k)).filter((s): s is TourStep => !!s).map((step) => ({ till: t, step, n: 0 }))).map((f, i) => ({ ...f, n: i }));

/** Reads the same value from the chain right now, so the page can say whether the recorded handle is still the current one. */
function useStillCurrent(step: TourStep) {
  const pc = usePc();
  return useQuery({
    queryKey: ["tour-current", step.handle],
    staleTime: 60_000,
    retry: 1,
    enabled: step.read.fn !== "__event",
    queryFn: async (): Promise<"current" | "changed"> => {
      if (step.read.fn === "__event") {
        const r = await pc.getTransactionReceipt({ hash: step.tx });
        const needle = step.handle.slice(2).toLowerCase();
        return r.logs.some((l) => l.data.toLowerCase().includes(needle) || l.topics.some((t) => t.toLowerCase().includes(needle))) ? "current" : "changed";
      }
      const args = step.read.args.map((a) => BigInt(a));
      const res = await pc.readContract({ address: ADDR[step.read.contract] as Address, abi: ABIS[step.read.contract] as never, functionName: step.read.fn as never, args: args as never });
      const now = (step.read.pick !== undefined ? (res as readonly unknown[])[step.read.pick] : res) as string;
      return now.toLowerCase() === step.handle.toLowerCase() ? "current" : "changed";
    },
  });
}

/** The real refusal, with the two long hex values left out so it reads on a phone. */
function refusalText(r: string) {
  return r.replace(/0x[0-9a-fA-F]{40,}/g, (m) => `${m.slice(0, 8)}…${m.slice(-4)}`);
}

function SeatCard({ who, subtitle, handle, seat, kind, revealed, hiddenText }: { who: string; subtitle: string; handle: Hex; seat?: Seat; kind: "usdc" | "bool"; revealed: boolean; hiddenText: string }) {
  const can = !!seat && seat.value !== null;
  return (
    <div className={`seat${revealed && !can ? " no" : ""}`}>
      <h4>{who}</h4>
      <p className="small muted" style={{ margin: 0 }}>{subtitle}</p>
      <div className="value" aria-live="polite">
        {!revealed ? <Cipher handle={handle} /> : can ? <PrintOut text={formatClear(BigInt(seat!.value!), kind)} /> : <span>{hiddenText}</span>}
      </div>
      {revealed && !can && seat?.refused && <p className="small muted" style={{ margin: 0 }}>The key service answered: {refusalText(seat.refused)}</p>}
    </div>
  );
}

function StepView({ f, total, onPrev, onNext }: { f: Flat; total: number; onPrev: () => void; onNext: () => void }) {
  const { till, step } = f;
  const [revealed, setRevealed] = useState(false);
  const live = useStillCurrent(step);
  return (
    <Receipt title={`${till.name} · till #${till.id}`} tag={`step ${f.n + 1} of ${total}`}>
      <div className="stack">
        <div className="spread">
          <b style={{ fontSize: "1.2rem" }}>{step.title}</b>
          <StatusPill status={till.status as StatusName} />
        </div>
        <p style={{ margin: 0 }}>{step.explain}</p>
        <p className="small muted" style={{ margin: 0 }}>
          {till.story} {till.status === "OnSchedule" ? `Check ${till.checksDone} of ${till.checksInTerm} done.` : ""}
        </p>
        <div className="seats">
          <SeatCard who="Anyone on the internet" subtitle="Reading the public chain" handle={step.handle} kind={step.kind} revealed={revealed} seat={{ value: null }} hiddenText="Still locked. Nothing to read." />
          <SeatCard who="The merchant" subtitle="The wallet that owns this till" handle={step.handle} kind={step.kind} revealed={revealed} seat={step.merchant} hiddenText="Not allowed." />
          <SeatCard who="The lender" subtitle="The wallet that lent the money" handle={step.handle} kind={step.kind} revealed={revealed} seat={step.lender} hiddenText="Not allowed. The chain refuses." />
        </div>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <button className="btn seal" type="button" onClick={() => setRevealed((r) => !r)}>
            {revealed ? "Lock it again" : "Show what each of them can read"}
          </button>
          <a className="btn ghost" href={txUrl(step.tx)} target="_blank" rel="noreferrer">
            {step.txLabel} on BscScan
          </a>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {step.read.fn === "__event" ? "This value was written by the payment on BscScan above, not read from the chain now." : live.isLoading ? "Checking the chain…" : live.data === "current" ? <><Pill tone="ok">live</Pill> This is the value the chain holds for this till right now.</> : live.isError ? "Could not reach the chain to double-check." : <><Pill tone="warn">older</Pill> A later payment has replaced this value. What you see is what it was when recorded.</>}
        </p>
        <div className="spread">
          <button className="btn ghost small" type="button" onClick={onPrev} disabled={f.n === 0}>
            Back
          </button>
          <button className="btn small" type="button" onClick={onNext}>
            {f.n === total - 1 ? "Finish" : "Next"}
          </button>
        </div>
      </div>
    </Receipt>
  );
}

export default function TourPage() {
  const [i, setI] = useState(-1); // -1 intro, FLAT.length outro
  const total = FLAT.length;
  const cur = i >= 0 && i < total ? FLAT[i] : undefined;
  const go = (n: number) => setI(Math.max(-1, Math.min(total, n)));
  const tills = TILLS.filter((t) => PICK[t.id]);

  return (
    <div className="wrap page">
      <div className="stack" style={{ marginBottom: 22 }}>
        <span className="eyebrow">Guided tour · live data</span>
        <h1>See who can read what</h1>
        <p className="lede">Three real tills on the BNB testnet. For each number, see it from three seats: a stranger, the merchant and the lender.</p>
        <PageFor>Walk through real values from live tills and see, one at a time, that the chain keeps them locked for everyone except the people meant to read them. No wallet needed.</PageFor>
      </div>

      <div className="tourbar" aria-hidden="true" style={{ marginBottom: 16 }}>
        {FLAT.map((f) => (
          <i key={f.n} className={f.n <= i ? "on" : ""} />
        ))}
      </div>

      {i === -1 && (
        <Receipt title="Before you start" tag="no wallet needed">
          <div className="stack">
            <p>
              Everything on the next screens is real. Each number comes from a till that exists on the chain today. The page reads the locked value from the chain itself, and shows what the merchant&apos;s wallet and the lender&apos;s wallet could unlock when this tour was recorded on{" "}
              <b>{new Date(data.capturedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</b>.
            </p>
            <ul className="plainlist">
              {tills.map((t) => (
                <li key={t.id}>
                  <b>{t.name}</b> (till #{t.id}). {t.story}
                </li>
              ))}
            </ul>
            <p className="small muted">The key service refused every seat that was not allowed. Those refusals are real too, and are shown as they came back.</p>
            <button className="btn seal" type="button" onClick={() => go(0)}>
              Start the tour
            </button>
          </div>
        </Receipt>
      )}

      {cur && <StepView key={`${cur.till.id}-${cur.step.key}`} f={cur} total={total} onPrev={() => go(i - 1)} onNext={() => go(i + 1)} />}

      {i >= total && (
        <Receipt title="That is the whole idea" tag="end of the tour">
          <div className="stack">
            <p>
              A stranger saw a locked strip every time. The merchant read their own numbers. The lender read one number it needs, the advance it paid out, and was refused everything else, yet it can still trust the till, because
              the chain tells it one public yes or no at each progress check.
            </p>
            {tills.map((t) => (
              <p key={t.id} className="small" style={{ margin: 0 }}>
                <b>{t.name}</b>: {t.status === "OnSchedule" ? "on schedule" : t.status === "Repaid" ? "repaid" : t.status === "Default" ? "defaulted" : t.status}
                {t.lastCheckTx && (
                  <>
                    {" "}
                    (<a href={txUrl(t.lastCheckTx)} target="_blank" rel="noreferrer">last check on BscScan</a>)
                  </>
                )}
              </p>
            ))}
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <Link className="btn seal" href="/try">
                Try it yourself
              </Link>
              <button className="btn ghost" type="button" onClick={() => go(-1)}>
                Start again
              </button>
              <Link className="btn ghost" href="/trust">
                The full privacy table
              </Link>
            </div>
          </div>
        </Receipt>
      )}
    </div>
  );
}
