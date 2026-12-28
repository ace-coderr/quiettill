"use client";

import { useEffect, useState } from "react";
import { decodeEventLog, isAddress, zeroAddress, type Address, type Hex } from "viem";
import QRCode from "qrcode";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { Gate } from "@/components/Wallet";
import { MerchantBar } from "@/components/MerchantBar";
import { Secret, asBool } from "@/components/Secret";
import { ChainErrorBox, Empty, ErrorNote, KV, Loading, Pill, Receipt, PageFor, PageHead } from "@/components/ui";
import { useAction, useSend, useWallet } from "@/lib/hooks";
import { A, invoicesFor, payLink, routerAbi, registryAbi, useActiveMerchant, useInvoice, useRefreshAll, type InvoiceRow } from "@/lib/till";
import { errorText, parseUnits6, shortAddr, txUrl } from "@/lib/format";
import { useReveal } from "@/lib/reveal";
import { markSeenPaid } from "@/lib/seen-paid";

function Register({ onDone }: { onDone: () => void }) {
  const w = useWallet();
  const send = useSend();
  const act = useAction();
  const [name, setName] = useState("");
  const [payout, setPayout] = useState("");
  const payoutAddr = (payout.trim() || w.address || "") as string;
  const valid = name.trim().length > 0 && name.trim().length <= 48 && isAddress(payoutAddr);
  return (
    <Receipt title="Open a till" tag="step 1">
      <div className="stack">
        <p>Give your business a name your customers will recognise. It is public. Everything about your sales stays private.</p>
        <label className="field">
          Business name
          <input className="input" value={name} maxLength={48} onChange={(e) => setName(e.target.value)} placeholder="Corner Coffee" />
        </label>
        <label className="field">
          Where payments are paid out
          <input className="input" value={payout} onChange={(e) => setPayout(e.target.value)} placeholder={w.address ?? "0x…"} aria-invalid={payout !== "" && !isAddress(payout)} />
          <span className="hint">Leave blank to use your connected wallet.</span>
        </label>
        <ErrorNote text={act.error} />
        <button
          className="btn seal"
          disabled={!valid || act.pending}
          type="button"
          onClick={async () => {
            await act.run(async () => {
              await send({ address: A.registry, abi: registryAbi, functionName: "register", args: [name.trim(), payoutAddr as Address] });
              onDone();
            }, errorText);
          }}
        >
          {act.pending ? "Opening…" : "Open my till"}
        </button>
      </div>
    </Receipt>
  );
}

function Created({ link }: { link: string }) {
  const [qr, setQr] = useState<string>("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    QRCode.toDataURL(link, { margin: 0, width: 336, color: { dark: "#151822", light: "#ffffff" } }).then(setQr).catch(() => setQr(""));
  }, [link]);
  return (
    <div className="callout ok stack">
      <p>
        <b>Invoice created.</b> Send this link to your customer.
      </p>
      <div className="copyline">
        <input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Pay link" />
        <button
          className="btn small"
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {qr && (
        <div className="qr">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code for the pay link" />
        </div>
      )}
    </div>
  );
}

function CreateInvoice({ merchantId }: { merchantId: bigint }) {
  const w = useWallet();
  const sdk = useZamaSDK();
  const send = useSend();
  const act = useAction();
  const refresh = useRefreshAll();
  const [amount, setAmount] = useState("");
  const [payer, setPayer] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [phase, setPhase] = useState<string>("");
  const units = parseUnits6(amount);
  const valid = units !== undefined && units > 0n && (payer.trim() === "" || isAddress(payer.trim()));

  return (
    <Receipt title="New invoice" tag="encrypted amount">
      <div className="stack">
        <label className="field">
          Amount (test dollars)
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="25.00" aria-invalid={amount !== "" && units === undefined} />
          <span className="hint">Locked on your device before it is sent. The chain never sees the number.</span>
        </label>
        <label className="field">
          Customer&apos;s wallet address (recommended)
          <input className="input" value={payer} onChange={(e) => setPayer(e.target.value)} placeholder="0x…" aria-invalid={payer !== "" && !isAddress(payer.trim())} />
          <span className="hint">Only that wallet can pay it, and only the two of you can read the amount.</span>
        </label>
        {payer.trim() === "" && (
          <p className="callout warn small" role="note" style={{ margin: 0 }}>
            Anyone can pay this, and someone determined could work out the amount by trying. Add the customer&apos;s wallet to keep it private.
          </p>
        )}
        <ErrorNote text={act.error} />
        <button
          className="btn seal"
          type="button"
          disabled={!valid || act.pending}
          onClick={async () => {
            setLink(null);
            await act.run(async () => {
              setPhase("Locking the amount… a few seconds");
              const enc = await sdk.encrypt({ values: [{ value: units!, type: "euint64" }], contractAddress: A.router, userAddress: w.address! });
              setPhase("Confirm in your wallet…");
              const { receipt } = await send({
                address: A.router,
                abi: routerAbi,
                functionName: "createInvoice",
                args: [merchantId, (payer.trim() || zeroAddress) as Address, enc.encryptedValues[0] as Hex, enc.inputProof as Hex],
              });
              let id: bigint | undefined;
              for (const l of receipt.logs) {
                try {
                  const d = decodeEventLog({ abi: routerAbi, data: l.data, topics: l.topics });
                  if (d.eventName === "InvoiceCreated") id = d.args.invoiceId as bigint;
                } catch {
                  /* not ours */
                }
              }
              if (id === undefined) throw new Error("The invoice was created but its number could not be read. Check the list below.");
              // An open invoice cannot be read by the customer, so the amount travels in the link fragment (never sent to a server).
              setLink(payLink(window.location.origin, merchantId, id) + (payer.trim() === "" ? `#amount=${amount.trim()}` : ""));
              setAmount("");
              setPayer("");
              await refresh();
            }, errorText);
            setPhase("");
          }}
        >
          {act.pending ? phase || "Working…" : "Create invoice"}
        </button>
        {act.pending && <div className="bar" />}
        {link && <Created link={link} />}
      </div>
    </Receipt>
  );
}

function InvoiceItem({ merchantId, row }: { merchantId: bigint; row: InvoiceRow }) {
  const inv = useInvoice(merchantId, row.invoiceId);
  const link = typeof window === "undefined" ? "" : payLink(window.location.origin, merchantId, row.invoiceId);
  const attempted = row.attempts.length > 0;
  // Only an unlocked result counts as paid: remembered for this visit, for the Try checklist.
  const w = useWallet();
  const { values } = useReveal();
  const unlocked = inv.data ? values[inv.data.paid] : undefined;
  useEffect(() => {
    if (w.address && unlocked !== undefined && asBool(unlocked)) markSeenPaid(w.address, merchantId, row.invoiceId);
  }, [w.address, unlocked, merchantId, row.invoiceId]);
  return (
    <tr>
      <td className="mono">#{String(row.invoiceId)}</td>
      <td className="mono">{row.payer === zeroAddress ? "Anyone" : shortAddr(row.payer)}</td>
      <td>
        <Secret read={inv} handle={inv.data?.amount} contract={A.router} who={row.payer === zeroAddress ? "you" : "you and the customer"} align="left" />
      </td>
      <td>
        {attempted ? (
          <Secret read={inv} handle={inv.data?.paid} contract={A.router} kind="bool" labels={["Paid", "Not paid"]} who={row.payer === zeroAddress ? "you" : "you and the customer"} align="left" />
        ) : (
          <Pill tone="idle">Waiting</Pill>
        )}
      </td>
      <td>
        <button className="btn ghost small" type="button" onClick={() => navigator.clipboard?.writeText(link)}>
          Copy link
        </button>{" "}
        <a className="small" href={txUrl(row.created.txHash)} target="_blank" rel="noreferrer">
          tx
        </a>
      </td>
    </tr>
  );
}

function Till() {
  const w = useWallet();
  const m = useActiveMerchant(w.address);
  const refresh = useRefreshAll();
  const [showNew, setShowNew] = useState(false);

  if (m.isLoading) return <Loading label="Looking for your tills on the chain…" />;
  if (m.isError && !m.data) return <ChainErrorBox q={m} />;
  if (!m.active || showNew) {
    return (
      <div className="stack">
        <Register
          onDone={async () => {
            setShowNew(false);
            await refresh();
            await m.refetch();
          }}
        />
        {m.active && (
          <button className="link" type="button" onClick={() => setShowNew(false)}>
            Back to {m.active.name}
          </button>
        )}
      </div>
    );
  }
  const rows = invoicesFor(m.data, m.active.id);
  return (
    <div className="stack">
      <MerchantBar merchants={m.merchants} active={m.active} choose={m.choose} />
      <div className="grid2">
        <CreateInvoice merchantId={m.active.id} />
        <Receipt title="Your till" tag={`#${String(m.active.id)}`}>
          <KV k="Invoices issued" hint="Counted from public events">
            <b className="mono">{rows.length}</b>
          </KV>
          <KV k="Payment attempts" hint="You see that a payment arrived, not how much">
            <b className="mono">{rows.reduce((n, r) => n + r.attempts.length, 0)}</b>
          </KV>
          <div style={{ marginTop: 14 }}>
            <button className="btn ghost small" type="button" onClick={() => setShowNew(true)}>
              Open another till
            </button>
          </div>
        </Receipt>
      </div>
      <div className="plain">
        <h3>Invoices</h3>
        {rows.length === 0 ? (
          <Empty title="No invoices yet">Create your first invoice and send the link to a customer.</Empty>
        ) : (
          <div className="tablewrap">
            <table className="t">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Customer</th>
                  <th>Amount</th>
                  <th>Paid?</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <InvoiceItem key={String(r.invoiceId)} merchantId={m.active!.id} row={r} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MerchantPage() {
  return (
    <div className="wrap page">
      <PageHead eyebrow="Merchant · Till" title="Your till" lede={<>Create an invoice, send a link, and see when it is paid.</>}>Open a till, create invoices with a locked amount and send customers a pay link.</PageHead>
      <Gate>
        <Till />
      </Gate>
    </div>
  );
}
