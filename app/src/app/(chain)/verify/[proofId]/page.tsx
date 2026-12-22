"use client";

import { use } from "react";
import { BaseError, ContractFunctionRevertedError } from "viem";
import { Secret } from "@/components/Secret";
import { AgentIdentity } from "@/components/AgentIdentity";
import { ErrorNote, KV, Loading, Pill, Receipt, PageFor, PageHead } from "@/components/ui";
import { useWallet } from "@/lib/hooks";
import { A, useMerchantPublic } from "@/lib/till";
import { PROOF_TTL, question, useProof } from "@/lib/proofs";
import { addrUrl, shortAddr } from "@/lib/format";

const when = (t: number) => (t ? new Date(t * 1000).toLocaleString() : "");

function Receipted({ id }: { id: bigint }) {
  const w = useWallet();
  const p = useProof(id);
  const till = useMerchantPublic(p.data?.merchantId);

  if (p.isLoading) return <Loading label="Reading the receipt…" />;
  // A receipt that has loaded stays on screen if a later refresh fails. "No such proof" is only said when the contract says so:
  // a read that never arrived (the mixnet drops some) is reported as that.
  if (!p.data || p.data.verifier === "0x0000000000000000000000000000000000000000") {
    const unread = p.isError && !(p.error instanceof BaseError && p.error.walk((e) => e instanceof ContractFunctionRevertedError));
    return <ErrorNote text={unread ? "Could not read the chain just now. Trying again…" : "No proof with that number exists."} />;
  }
  const r = p.data;
  const mine = w.address?.toLowerCase() === r.verifier.toLowerCase();

  return (
    <div className="stack">
      <Receipt title="Revenue proof" tag={`#${String(r.id)}`}>
        <KV k="The question">{question(r)}</KV>
        <KV k="Till">
          {till.data?.name ?? "…"} <span className="muted mono">#{String(r.merchantId)}</span>
        </KV>
        <KV k="Asked by" hint="The verifier's wallet">
          <a className="mono" href={addrUrl(r.verifier)} target="_blank" rel="noreferrer">
            {shortAddr(r.verifier)}
          </a>
        </KV>
        <KV k="Agent identity" hint="Public, ERC-8004">
          <AgentIdentity address={r.verifier} />
        </KV>
        <KV k="Asked">{when(r.createdAt)}</KV>
        <KV k="Status" hint="Public">
          {r.state === "Approved" ? <Pill tone="ok">Approved</Pill> : r.state === "Declined" ? <Pill tone="idle">Declined</Pill> : r.state === "Expired" ? <Pill tone="idle">Expired</Pill> : <Pill tone="warn" pulse>Waiting for the merchant</Pill>}
        </KV>
        {r.decidedAt > 0 && <KV k="Answered">{when(r.decidedAt)}</KV>}
        {r.state === "Pending" && <KV k="Expires">{when(r.createdAt + PROOF_TTL)}</KV>}
        {r.state === "Approved" && (
          <KV k="The answer" hint="Only the verifier and the merchant can unlock it">
            <Secret handle={r.answer} contract={A.desk} kind="bool" labels={["Yes, at or above", "No, below"]} who="the verifier and the merchant" big />
          </KV>
        )}
      </Receipt>
      {r.state === "Approved" && !mine && (
        <p className="small muted">Anyone can see that this proof was approved. Only the wallet that asked, and the merchant, can read the yes or no.</p>
      )}
      {r.state === "Approved" && mine && <p className="small muted">You asked this one. Unlock the answer with your wallet; nothing leaves your browser.</p>}
    </div>
  );
}

export default function ReceiptPage({ params }: { params: Promise<{ proofId: string }> }) {
  const p = use(params);
  if (!/^\d+$/.test(p.proofId) || p.proofId === "0") {
    return (
      <div className="wrap page">
        <ErrorNote text="This receipt link looks wrong." />
      </div>
    );
  }
  return (
    <div className="wrap page">
      <PageHead eyebrow="ProofDesk · Receipt" title={`Revenue proof #${p.proofId}`} lede={<>A yes or no about a till&apos;s verified revenue. The revenue itself is never shown.</>}>Read the one yes or no answer to a revenue question you asked. The revenue itself is never shown.</PageHead>
      <Receipted id={BigInt(p.proofId)} />
    </div>
  );
}
