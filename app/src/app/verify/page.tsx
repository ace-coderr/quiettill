"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Gate } from "@/components/Wallet";
import { Secret } from "@/components/Secret";
import { Empty, ErrorNote, KV, Loading, Pill, Receipt, PageFor } from "@/components/ui";
import { useAction, useEvents, useSend, useWallet } from "@/lib/hooks";
import { A, deskAbi, merchantsFrom, useRefreshAll } from "@/lib/till";
import { LADDER, MAX_WINDOW, PROOF_MAX_PER_EPOCH, PROOF_TTL, PROOF_WINDOW, question, useQuota, useVerifierProofs, type ProofRow } from "@/lib/proofs";
import { errorText, shortAddr } from "@/lib/format";
import { decodeEventLog } from "viem";

const stateTone = (s: ProofRow["state"]) => (s === "Approved" ? "ok" : s === "Pending" ? "warn" : "idle");

function Verify() {
  const w = useWallet();
  const router = useRouter();
  const events = useEvents();
  const proofs = useVerifierProofs(w.address);
  const send = useSend();
  const refresh = useRefreshAll();
  const act = useAction();
  const [till, setTill] = useState("");
  const [window, setWindow] = useState(7);
  const [rung, setRung] = useState(2);

  const early = events.data ? merchantsFrom(events.data) : [];
  const chosenEarly = till === "" ? early[early.length - 1]?.id : BigInt(till);
  const quota = useQuota(chosenEarly, w.address);
  const openMine = (proofs.data ?? []).some((p) => chosenEarly !== undefined && p.merchantId === chosenEarly && p.state === "Pending");
  const when = (t: number) => new Date(t * 1000).toLocaleString();
  const block = quota.data?.closed
    ? "This till has closed its inbox to new requests for now."
    : openMine
      ? "You already have an open request on this till. Wait for the merchant to answer it."
      : quota.data?.verifierBlocked
        ? `This till answered you recently. You can ask again after ${when(quota.data.verifierAt)}.`
        : quota.data?.merchantBlocked
          ? `This till has given its answers for now. It can answer again after ${when(quota.data.merchantAt)}.`
          : null;

  if (events.isLoading || proofs.isLoading) return <Loading label="Finding tills…" />;
  if (events.isError) return <ErrorNote text="Could not read the chain right now. Check your connection and reload the page." />;
  const tills = merchantsFrom(events.data);
  const mine = proofs.data ?? [];
  const chosen = till === "" ? tills[tills.length - 1]?.id : BigInt(till);

  return (
    <div className="stack">
      <div className="grid2">
        <Receipt title="Ask a question" tag="one yes or no">
          {tills.length === 0 ? (
            <p className="muted">No tills exist yet.</p>
          ) : (
            <div className="stack">
              <label className="field">
                Which till
                <select className="input" value={chosen === undefined ? "" : String(chosen)} onChange={(e) => setTill(e.target.value)}>
                  {tills.map((t) => (
                    <option key={String(t.id)} value={String(t.id)}>
                      {t.name} (#{String(t.id)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Look back over
                <select className="input" value={window} onChange={(e) => setWindow(Number(e.target.value))}>
                  {Array.from({ length: MAX_WINDOW }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      the last {n} day{n === 1 ? "" : "s"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Is it at least
                <select className="input" value={rung} onChange={(e) => setRung(Number(e.target.value))}>
                  {LADDER.map((n, i) => (
                    <option key={n} value={i}>
                      {n.toLocaleString("en-US")} cUSDC
                    </option>
                  ))}
                </select>
                <span className="hint">Only these levels can be asked, so nobody can narrow a till&apos;s revenue down by guessing numbers.</span>
              </label>
              <p className="callout" style={{ margin: 0 }}>
                <b>{question({ window, rung })}</b>
              </p>
              <ErrorNote text={act.error} />
              {block && (
                <div className="callout warn" role="status">
                  <p>{block}</p>
                </div>
              )}
              <button
                className="btn seal"
                type="button"
                disabled={act.pending || chosen === undefined || !!block}
                onClick={() =>
                  act.run(async () => {
                    const { receipt } = await send({ address: A.desk, abi: deskAbi, functionName: "request", args: [chosen!, window, rung] });
                    let id: bigint | undefined;
                    for (const l of receipt.logs) {
                      try {
                        const d = decodeEventLog({ abi: deskAbi, data: l.data, topics: l.topics as [`0x${string}`, ...`0x${string}`[]] });
                        if (d.eventName === "ProofRequested") id = (d.args as unknown as { id: bigint }).id;
                      } catch {
                        /* not ours */
                      }
                    }
                    await refresh();
                    if (id !== undefined) router.push(`/verify/${id}`);
                  }, errorText)
                }
              >
                {act.pending ? "Sending…" : "Send the request"}
              </button>
              <p className="small muted" style={{ margin: 0 }}>
                The merchant decides. They get {PROOF_TTL / 3600} hours to answer, answer you at most once in {PROOF_WINDOW / 3600} hours, and give {PROOF_MAX_PER_EPOCH} answers in {PROOF_WINDOW / 3600} hours to anyone. One open request per till at a time.
              </p>
            </div>
          )}
        </Receipt>
        <Receipt title="What you will and will not learn" tag="public rules">
          <KV k="You learn">One yes or no per request</KV>
          <KV k="You never learn">The revenue, a day&apos;s total, or any invoice</KV>
          <KV k="Who can read the answer">You and the merchant</KV>
          <KV k="Counts" hint="Credit sales only">One customer cannot pad it past the per-customer cap</KV>
        </Receipt>
      </div>

      <Receipt title="Your requests" tag={w.address ? shortAddr(w.address) : ""}>
        {mine.length === 0 ? (
          <Empty title="Nothing sent yet">Your questions and their answers appear here.</Empty>
        ) : (
          <div className="stack">
            {mine.map((r) => (
              <div className="plain stack" style={{ gap: 8 }} key={String(r.id)}>
                <div className="spread">
                  <b>{question(r)}</b>
                  <Pill tone={stateTone(r.state)} pulse={r.state === "Pending"}>
                    {r.state === "Pending" ? "Waiting for the merchant" : r.state}
                  </Pill>
                </div>
                <KV k="Till">{tills.find((t) => t.id === r.merchantId)?.name ?? "Till"} <span className="muted mono">#{String(r.merchantId)}</span></KV>
                {r.state === "Approved" && (
                  <KV k="The answer">
                    <Secret handle={r.answer} contract={A.desk} kind="bool" labels={["Yes, at or above", "No, below"]} who="the verifier and the merchant" />
                  </KV>
                )}
                <p className="small muted" style={{ margin: 0 }}>
                  <a href={`/verify/${r.id}`}>Receipt #{String(r.id)}</a> · share it to show the question and its status
                </p>
              </div>
            ))}
          </div>
        )}
      </Receipt>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <div className="wrap page">
      <div className="stack" style={{ marginBottom: 22 }}>
        <span className="eyebrow">Verifier · ProofDesk</span>
        <h1>Check a till&apos;s revenue, privately</h1>
        <p className="lede">Landlords, suppliers and marketplaces can ask one question: does this till clear a level? The answer is a yes or no only you can read.</p>
        <PageFor>Ask a till one revenue question and read the yes or no it sends back, if the merchant agrees.</PageFor>
      </div>
      <Gate>
        <Verify />
      </Gate>
    </div>
  );
}
