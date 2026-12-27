"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Clerk } from "./Clerk";
import { ConnectButton } from "./NavWallet";
import { ChainError, ErrorNote } from "./ui";
import { useAction, useTbnb, useWallet } from "@/lib/hooks";
import { refreshChain } from "@/lib/walletlite";
import { CHAIN_PARAMS, FAUCET_URL } from "@/lib/consts";
import { errorText } from "@/lib/format";
import { useQuietRoute } from "@/lib/route";

/** The same network the button adds, for typing into the wallet by hand. */
function ManualSteps() {
  const rows: [string, string][] = [
    ["Network name", CHAIN_PARAMS.chainName],
    ["RPC URL", CHAIN_PARAMS.rpcUrls[0]!],
    ["Chain ID", "97"],
    ["Currency symbol", CHAIN_PARAMS.nativeCurrency.symbol],
    ["Block explorer", CHAIN_PARAMS.blockExplorerUrls[0]!],
  ];
  return (
    <div className="bynetwork">
      <p>
        <b>Switch by hand:</b> open your wallet, find its list of networks, choose to add a network manually, enter these values, save, and select it. This page notices by itself.
      </p>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="mono">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The one switch button, used by the Gate and the checklist: every failure is said in words, with the steps to do it by hand. */
export function SwitchNetwork({ seal = false }: { seal?: boolean }) {
  const w = useWallet();
  const act = useAction();
  // Wallets do not always announce a change made inside them, so while this is on screen the network is read again and again.
  useEffect(() => {
    const t = window.setInterval(() => void refreshChain(), 2_500);
    return () => window.clearInterval(t);
  }, []);
  return (
    <>
      <button className={`btn${seal ? " seal" : ""}`} disabled={act.pending} onClick={() => act.run(w.switchToBsc, errorText)} type="button">
        {act.pending ? "Waiting for your wallet…" : "Switch to BNB testnet"}
      </button>
      <ErrorNote text={act.error} />
      {act.error && <ManualSteps />}
    </>
  );
}

/** Shown while the wallet has not said which network it is on, or when it would not say. */
export function NetworkUnknown() {
  const w = useWallet();
  const [asking, setAsking] = useState(false);
  if (!w.networkUnread) return <p className="muted" role="status">Asking your wallet which network it is on…</p>;
  return (
    <div className="callout warn" role="alert">
      <p>
        Your wallet did not say which network it is on.{" "}
        <button
          className="link"
          type="button"
          disabled={asking}
          onClick={async () => {
            setAsking(true);
            await refreshChain();
            setAsking(false);
          }}
        >
          {asking ? "Asking…" : "Try again"}
        </button>
      </p>
    </div>
  );
}

/** Wraps a page section: asks to connect, switch network, or top up gas before showing children. */
export function Gate({ children, needGas = true }: { children: ReactNode; needGas?: boolean }) {
  const w = useWallet();
  const route = useQuietRoute();
  const gas = useTbnb(w.address);
  if (!w.isConnected) {
    return (
      <div className="plain stack">
        <Clerk size={64} />
        <h3>{w.restoring ? "One moment" : "Connect your wallet"}</h3>
        {!w.restoring && <p className="muted">You need a wallet to continue. Nothing is shared until you approve it.</p>}
        <ConnectButton />
      </div>
    );
  }
  if (w.checkingNetwork || w.networkUnread) return <NetworkUnknown />;
  if (w.wrongNetwork) {
    return (
      <div className="callout warn stack">
        <p>
          <b>Wrong network.</b> QuietTill runs on BNB Smart Chain testnet.
        </p>
        <SwitchNetwork />
      </div>
    );
  }
  return (
    <>
      {route.on && (
        <p className="small muted" style={{ marginTop: 0 }}>
          Quiet Route is on: reading and unlocking go through the mixnet. <b>Your wallet sends this transaction itself</b>, over its own connection.
        </p>
      )}
      {needGas && gas.failed && (
        <div className="callout warn" style={{ marginBottom: 16 }}>
          <p>
            Your test BNB balance: <ChainError q={gas.read} />
          </p>
        </div>
      )}
      {needGas && gas.low && (
        <div className="callout warn" style={{ marginBottom: 16 }}>
          <p>
            <b>You are almost out of testnet BNB.</b> Transactions need a tiny amount for fees. It is free:{" "}
            <a href={FAUCET_URL} target="_blank" rel="noreferrer">
              get test BNB from the official faucet
            </a>
            .
          </p>
        </div>
      )}
      {children}
    </>
  );
}
