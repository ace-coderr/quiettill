"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Address, Hex } from "viem";
import { useReveal } from "@/lib/reveal";
import { useEntitled, useWallet } from "@/lib/hooks";
import { ZERO_HANDLE, fmtUnits, shortHandle } from "@/lib/format";
import { ChainError, type ChainRead } from "./ui";
import { Cipher, Lock, PrintOut, Sparks, asBool, formatClear, type SecretKind } from "./cipher";

export { Cipher, PrintOut, Sparks, asBool, formatClear };
export type { SecretKind };

interface Props {
  handle?: Hex | string;
  /** The contract that computed the value (the one that holds the permission). */
  contract: Address;
  kind?: SecretKind;
  labels?: [string, string];
  /** Who is allowed to unlock it, in plain words. Shown to everyone else. */
  who: string;
  big?: boolean;
  align?: "left" | "right";
  /** The query the handle came from, so a failed read can be told apart from a value that is not there. */
  read?: ChainRead;
  /** Extra line under the value. */
  note?: ReactNode;
}

/**
 * Every encrypted value in the app goes through this component. Everyone sees the real handle as a redacted strip.
 * Only a wallet the contract has allowed can unlock it; that wallet's browser decrypts it and the strip prints out into the number.
 */
export function Secret({ handle, contract, kind = "usdc", labels, who, big, align = "right", read, note }: Props) {
  const w = useWallet();
  const h = handle as Hex | undefined;
  const { values, busy, reveal } = useReveal();
  const ent = useEntitled(h, contract, w.address);
  const empty = !h || h === ZERO_HANDLE;
  const value = h ? values[h] : undefined;
  const working = !!h && busy.has(h);

  if (!empty && value !== undefined) {
    return (
      <span className={`secret${align === "left" ? " left" : ""}`}>
        <span className="slamwrap">
          <span className={`figure${big ? " big" : ""}`} aria-live="polite">
            <PrintOut text={formatClear(value, kind, labels)} />
          </span>
          <Sparks />
        </span>
        {note}
      </span>
    );
  }

  return (
    <span className={`secret${align === "left" ? " left" : ""}`}>
      <Cipher handle={h} working={working} />
      {!empty && (
        <span className="actions">
          {ent.entitled ? (
            <button className="btn small ghost" type="button" disabled={working} onClick={() => reveal([{ handle: h!, contract }])}>
              {working ? "Unlocking…" : "Unlock"}
            </button>
          ) : (
            <span className="why">{ent.read.isError ? <ChainError q={ent.read} /> : w.isConnected && ent.loading ? "Checking access…" : `Hidden from you. Only ${who} can unlock this.`}</span>
          )}
        </span>
      )}
      {h === ZERO_HANDLE && <span className="why">Nothing recorded yet.</span>}
      {!h && <span className="why">{read?.isError ? <ChainError q={read} /> : "Reading the chain…"}</span>}
      {note}
    </span>
  );
}
