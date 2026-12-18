"use client";

import { useEffect, useState } from "react";
import { isAddress, type Address } from "viem";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { Gate } from "@/components/Wallet";
import { Empty, ErrorNote, KV, Loading, Pill, Receipt, PageFor } from "@/components/ui";
import { useAction, useWallet } from "@/lib/hooks";
import { DELEGATED, DURATIONS, remaining, useGrants, type Grant } from "@/lib/delegation";
import { errorText, shortAddr } from "@/lib/format";
import { useRefreshAll } from "@/lib/till";

function useNow() {
  const [n, setN] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setN(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return n;
}

function Access() {
  const w = useWallet();
  const sdk = useZamaSDK();
  const refresh = useRefreshAll();
  const grants = useGrants(w.address, "given");
  const now = useNow();
  const give = useAction();
  const revoke = useAction();
  const [who, setWho] = useState("");
  const [days, setDays] = useState<number>(7);
  const [phase, setPhase] = useState("");
  const [busyFor, setBusyFor] = useState<string>("");

  const valid = isAddress(who);
  const same = valid && who.toLowerCase() === w.address?.toLowerCase();

  async function grant() {
    await give.run(async () => {
      const expirationDate = new Date(Date.now() + days * 86_400_000);
      for (let i = 0; i < DELEGATED.length; i++) {
        const c = DELEGATED[i]!;
        setPhase(`Giving read access to your ${c.label.toLowerCase()} (${i + 1} of ${DELEGATED.length}). Confirm in your wallet…`);
        await sdk.delegations.delegateDecryption({ contractAddress: c.address as Address, delegateAddress: who as Address, expirationDate });
      }
      setWho("");
      await refresh();
    }, errorText);
    setPhase("");
  }

  async function takeBack(g: Grant) {
    setBusyFor(g.counterparty);
    await revoke.run(async () => {
      const toRevoke = g.contracts.filter((c) => c.active);
      for (let i = 0; i < toRevoke.length; i++) {
        const c = toRevoke[i]!;
        setPhase(`Removing access to your ${c.label.toLowerCase()} (${i + 1} of ${toRevoke.length}). Confirm in your wallet…`);
        await sdk.delegations.revokeDelegation({ contractAddress: DELEGATED.find((d) => d.key === c.key)!.address as Address, delegateAddress: g.counterparty });
      }
      await refresh();
    }, errorText);
    setPhase("");
    setBusyFor("");
  }

  const list = grants.data ?? [];
  const live = list.filter((g) => g.active && g.expiry > now);
  const past = list.filter((g) => !(g.active && g.expiry > now));

  return (
    <div className="stack">
      <div className="grid2">
        <Receipt title="Give someone read access" tag="time-boxed">
          <div className="stack">
            <label className="field">
              Their wallet address
              <input className="input mono" value={who} onChange={(e) => setWho(e.target.value.trim())} placeholder="0x…" aria-invalid={who !== "" && (!valid || same)} spellCheck={false} />
              <span className="hint">Your accountant, an auditor or a lender doing due diligence.</span>
            </label>
            <label className="field">
              For how long
              <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {DURATIONS.map((d) => (
                  <option key={d.days} value={d.days}>
                    {d.label}
                  </option>
                ))}
              </select>
              <span className="hint">Access stops by itself at the end. You can also take it back at any time.</span>
            </label>
            {same && <p className="small" style={{ color: "var(--bad)", margin: 0 }}>That is your own wallet. Use the address of the person you are sharing with.</p>}
            <ErrorNote text={give.error} />
            <button className="btn seal" type="button" disabled={!valid || same || give.pending} onClick={grant}>
              {give.pending ? phase || "Working…" : `Give ${days} day${days === 1 ? "" : "s"} of read access`}
            </button>
            {give.pending && <div className="bar" />}
            <p className="small muted" style={{ margin: 0 }}>
              This takes {DELEGATED.length} quick approvals, one for each part of your books ({DELEGATED.map((d) => d.label.toLowerCase()).join(", ")}). They can read, never change anything, and it covers every till this wallet owns.
            </p>
          </div>
        </Receipt>
        <Receipt title="What they can and cannot do" tag="read only">
          <KV k="Can read" hint="By unlocking it in their own browser">Daily totals, invoices, advance and debt, escrow</KV>
          <KV k="Cannot">Send payments, borrow, approve proofs or change anything</KV>
          <KV k="Never reaches">Your wallet balance of cUSDC</KV>
          <KV k="Ends" hint="Even if you forget">On the date you picked</KV>
          <KV k="Not a copy" hint="Nothing is sent to them">They unlock it live from the chain, and stop when access ends</KV>
        </Receipt>
      </div>

      <Receipt title="Who has access now" tag={`${live.length}`}>
        {grants.isLoading ? (
          <Loading label="Looking up who you gave access to…" />
        ) : grants.isError ? (
          <ErrorNote text="Could not read the access list right now. Reload the page to try again." />
        ) : live.length === 0 ? (
          <Empty title="No one has access">When you give access it is listed here with the time left.</Empty>
        ) : (
          <div className="stack">
            {live.map((g) => (
              <div className="plain stack" style={{ gap: 8 }} key={g.counterparty}>
                <div className="spread">
                  <span className="mono">{g.counterparty}</span>
                  <Pill tone="ok" pulse>{remaining(g.expiry - now)}</Pill>
                </div>
                <KV k="Ends">{new Date(g.expiry * 1000).toLocaleString()}</KV>
                <KV k="Covers">{g.contracts.map((c) => c.label).join(", ")}</KV>
                <ErrorNote text={busyFor === g.counterparty ? revoke.error : null} />
                <div>
                  <button className="btn ghost small" type="button" disabled={revoke.pending} onClick={() => takeBack(g)}>
                    {revoke.pending && busyFor === g.counterparty ? phase || "Working…" : "Take access back"}
                  </button>
                </div>
                {revoke.pending && busyFor === g.counterparty && <div className="bar" />}
              </div>
            ))}
          </div>
        )}
      </Receipt>

      {past.length > 0 && (
        <Receipt title="Access that ended" tag={`${past.length}`}>
          <div className="stack">
            {past.map((g) => (
              <KV key={g.counterparty} k={<span className="mono">{shortAddr(g.counterparty)}</span>}>
                <Pill tone="idle">Access ended</Pill>
              </KV>
            ))}
          </div>
        </Receipt>
      )}
    </div>
  );
}

export default function AccessPage() {
  return (
    <div className="wrap page">
      <div className="stack" style={{ marginBottom: 22 }}>
        <span className="eyebrow">Merchant · Access</span>
        <h1>Let your accountant see your books</h1>
        <p className="lede">Read-only access that ends on its own, for the number of days you choose. You can pull it back at any moment.</p>
        <PageFor>Give an accountant or auditor read-only access to your books for a few days, and take it back whenever you like.</PageFor>
      </div>
      <Gate>
        <Access />
      </Gate>
    </div>
  );
}
