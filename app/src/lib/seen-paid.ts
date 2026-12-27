"use client";

/**
 * The invoices this wallet has unlocked and read as "Paid" during this visit, so the Try checklist can finish. The chain only
 * shows that a payment arrived, not whether it was enough. Like every decrypted value this lives in memory only: it is never
 * stored or sent, and a reload forgets it.
 */
const seen = new Set<string>();
const key = (owner: string, merchantId: bigint, invoiceId: bigint) => `${owner.toLowerCase()}:${merchantId}:${invoiceId}`;

export function markSeenPaid(owner: string, merchantId: bigint, invoiceId: bigint) {
  seen.add(key(owner, merchantId, invoiceId));
}

export const seenPaid = (owner: string, merchantId: bigint, invoiceId: bigint) => seen.has(key(owner, merchantId, invoiceId));
