"use client";

import { useState } from "react";
import type { Address, Hex } from "viem";
import { parseAbi } from "viem";
import { Gate } from "@/components/Wallet";
import { MerchantBar } from "@/components/MerchantBar";
import { Secret } from "@/components/Secret";
import { AgentIdentity } from "@/components/AgentIdentity";
import { Empty, ErrorNote, KV, Loading, Pill, Receipt, PageFor, PageHead } from "@/components/ui";
import { ACL_ADDRESS, useAction, useSend, usePc, useWallet } from "@/lib/hooks";
import { A, deskAbi, useActiveMerchant, useRefreshAll } from "@/lib/till";
import { LADDER, PROOF_MAX_PER_EPOCH, PROOF_TTL, PROOF_WINDOW, question, useMerchantProofs, useQuota, type ProofRow } from "@/lib/proofs";
import { errorText, shortAddr, txUrl } from "@/lib/format";

const aclAllow = parseAbi(["function allow(bytes32 handle, address account)"]);

const when = (t: number) => new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const left = (secs: number) => (secs >= 3600 ? `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m` : `${Math.max(0, Math.floor(secs / 60))}m`);

function Request({ r, merchantId }: { r: ProofRow; merchantId: bigint }) {
  const pc = usePc();
  const send = useSend();
  const refresh = useRefreshAll();
  const act = useAction();
  const quota = useQuota(merchantId, r.verifier);
  const [phase, setPhase] = useState("");
  const pending = r.state === "Pending";
  const blocked = quota.data?.verifierBlocked
    ? `This verifier was answered in the last ${PROOF_WINDOW / 3600} hours. It can be answered again in ${left(quota.data.verifierAt - Math.floor(Date.now() / 1000))}.`
    : quota.data?.merchantBlocked
      ? `This till has given its ${PROOF_MAX_PER_EPOCH} answers for the last ${PROOF_WINDOW / 3600} hours. The next one frees up in ${left(quota.data.merchantAt - Math.floor(Date.now() / 1000))}.`
      : "";

  async function approve() {
    await act.run(async () => {
      // The merchant's wallet lets the desk compare today's totals. One short permission per day that has sales; the desk can only compare, never read.
      for (let attempt = 0; attempt < 2; attempt++) {
        setPhase("Checking which of your daily totals the desk may compare…");
        const missing = (await pc.readContract({ address: A.desk, abi: deskAbi, functionName: "missingGrants", args: [merchantId, r.window] })) as Hex[];
        for (let i = 0; i < missing.length; i++) {
          setPhase(`Letting the desk compare your totals (${i + 1} of ${missing.length}). Confirm in your wallet…`);
          await send({ address: ACL_ADDRESS, abi: aclAllow, functionName: "allow", args: [missing[i]!, A.desk] });
        }
        setPhase("Approving. The yes or no is worked out privately…");
        try {
          await send({ address: A.desk, abi: deskAbi, functionName: "approve", args: [r.id] });
          await refresh();
          return;
        } catch (e) {
          // A customer paid between the permission step and the approval, so a total changed: do the permission step again once.
          if (attempt === 0 && /NotGranted/.test(JSON.stringify(e, Object.getOwnPropertyNames(e as object)))) continue;
          throw e;
        }
      }
    }, errorText);
    setPhase("");
  }

  return (
    <div className="plain stack" style={{ gap: 10 }}>
      <div className="spread">
        <b>{question(r)}</b>
        {pending ? <Pill tone="warn" pulse>Waiting for you</Pill> : r.state === "Approved" ? <Pill tone="ok">Approved</Pill> : r.state === "Declined" ? <Pill tone="idle">Declined</Pill> : <Pill tone="idle">Expired</Pill>}
      </div>
      <KV k="Asked by" hint="The verifier's wallet">
        <span className="mono">{shortAddr(r.verifier)}</span>
      </KV>
      <KV k="Agent identity" hint="Public, ERC-8004">
        <AgentIdentity address={r.verifier} />
      </KV>
      <KV k="Asked">{when(r.createdAt)}</KV>
      {pending && <KV k="Time left to answer"><span className="mono">{left(r.createdAt + PROOF_TTL - Math.floor(Date.now() / 1000))}</span></KV>}
      {r.state === "Approved" && (
        <KV k="The answer" hint="Only you and the verifier can unlock it">
          <Secret handle={r.answer} contract={A.desk} kind="bool" labels={["Yes, at or above", "No, below"]} who="the verifier and you" />
        </KV>
      )}
      {pending && (
        <>
          {blocked && <p className="small muted">{blocked}</p>}
          <ErrorNote text={act.error} />
          <div className="row">
            <button className="btn seal" type="button" disabled={act.pending || !!blocked} onClick={approve}>
              {act.pending ? phase || "Working…" : "Approve"}
            </button>
            <button
              className="btn ghost"
              type="button"
              disabled={act.pending}
              onClick={() =>
                act.run(async () => {
                  await send({ address: A.desk, abi: deskAbi, functionName: "decline", args: [r.id] });
                  await refresh();
                }, errorText)
              }
            >
              Decline
            </button>
          </div>
          {act.pending && <div className="bar" />}
        </>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        <a href={`/verify/${r.id}`}>Receipt #{String(r.id)}</a>
      </p>
    </div>
  );
}

function Inbox() {
  const w = useWallet();
  const m = useActiveMerchant(w.address);
  const id = m.active?.id;
  const proofs = useMerchantProofs(id);
  const send = useSend();
  const refresh = useRefreshAll();
  const closing = useAction();
  const quota = useQuota(id);

  if (m.isLoading || proofs.isLoading) return <Loading label="Opening your inbox…" />;
  if (m.isError || proofs.isError) return <ErrorNote text="Could not read the chain right now. Check your connection and reload the page." />;
  if (!m.active || id === undefined) return <Empty title="Open a till first">Proof requests arrive once you have a till. <a href="/merchant">Open one</a>.</Empty>;

  const mine = proofs.data?.rows ?? [];
  const open = mine.filter((r) => r.state === "Pending");
  const history = mine.filter((r) => r.state !== "Pending");

  return (
    <div className="stack">
      <MerchantBar merchants={m.merchants} active={m.active} choose={m.choose} />
      <div className="grid2">
        <Receipt title="Waiting for you" tag={`${open.length}`}>
          {open.length === 0 ? <p className="muted">No one is waiting on an answer.</p> : <div className="stack">{open.map((r) => <Request key={String(r.id)} r={r} merchantId={id} />)}</div>}
        </Receipt>
        <Receipt title="How answers work" tag="public rules">
          <KV k="What a verifier asks" hint="Always one of these amounts">{LADDER.map((n) => n.toLocaleString("en-US")).join(" · ")} cUSDC</KV>
          <KV k="What they learn" hint="Nothing else">Yes or no</KV>
          <KV k="Counts">Verified credit sales, no wash trades</KV>
          <KV k="Answers per verifier">1 in any {PROOF_WINDOW / 3600} hours</KV>
          <KV k="Answers per till">{PROOF_MAX_PER_EPOCH} in any {PROOF_WINDOW / 3600} hours, from anyone</KV>
          <KV k="Requests expire after">{PROOF_TTL / 3600} hours</KV>
          <KV k="Open requests per verifier">1 at a time</KV>
          <p className="small muted" style={{ marginTop: 10 }}>
            The limits roll: there is no midnight to wait for, and none to exploit. You decide every request; declining costs nothing.
          </p>
          <ErrorNote text={closing.error} />
          <button
            className="btn ghost small"
            type="button"
            disabled={closing.pending || quota.data === undefined}
            onClick={() =>
              closing.run(async () => {
                await send({ address: A.desk, abi: deskAbi, functionName: "setClosed", args: [id, !quota.data?.closed] });
                await quota.refetch();
                await refresh();
              }, errorText)
            }
          >
            {closing.pending ? "Working…" : quota.data?.closed ? "Open my inbox again" : "Close my inbox to new requests"}
          </button>
          {quota.data?.closed && <p className="small muted" style={{ marginTop: 8 }}>Your inbox is closed. Nobody can send a new request until you reopen it.</p>}
        </Receipt>
      </div>
      <Receipt title="History" tag={`${history.length}`}>
        {proofs.data && proofs.data.total > proofs.data.rows.length && <p className="small muted">Showing the newest {proofs.data.rows.length} of {proofs.data.total}.</p>}
        {history.length === 0 ? <p className="muted">Answered requests show up here.</p> : <div className="stack">{history.map((r) => <Request key={String(r.id)} r={r} merchantId={id} />)}</div>}
      </Receipt>
    </div>
  );
}

export default function ProofsPage() {
  return (
    <div className="wrap page">
      <PageHead eyebrow="Merchant · ProofDesk" title="Prove your revenue without showing it" lede={<>A landlord or supplier asks whether you clear a level. You say yes or no to the request, and they get a yes or no back. Never a number.</>}>Answer a landlord's or supplier's question about your revenue with a yes or no, without showing them any figures.</PageHead>
      <Gate>
        <Inbox />
      </Gate>
    </div>
  );
}
