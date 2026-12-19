"use client";

import Link from "next/link";
import type { MerchantInfo } from "@/lib/till";
import { shortAddr } from "@/lib/format";

export function MerchantBar({ merchants, active, choose }: { merchants: MerchantInfo[]; active?: MerchantInfo; choose: (id: bigint) => void }) {
  if (!active) return null;
  return (
    <div className="row small" style={{ justifyContent: "space-between", marginBottom: 14 }}>
      <span>
        Till: <b>{active.name}</b> <span className="muted mono">#{String(active.id)} · pays out to {shortAddr(active.payout)}</span>
      </span>
      <span className="row">
        {merchants.length > 1 && (
          <select className="input" style={{ width: "auto", minHeight: 34, padding: "4px 8px" }} value={String(active.id)} onChange={(e) => choose(BigInt(e.target.value))} aria-label="Choose till">
            {merchants.map((m) => (
              <option key={String(m.id)} value={String(m.id)}>
                {m.name} (#{String(m.id)})
              </option>
            ))}
          </select>
        )}
        <Link prefetch={false} href="/merchant" className="link">
          Manage tills
        </Link>
      </span>
    </div>
  );
}
