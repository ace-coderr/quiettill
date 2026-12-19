"use client";

import { useSyncExternalStore } from "react";

/** State of the encryption warm-up, shared so a phone can show it as a line under the page header (see WarmLine). */
export type WarmState = "idle" | "warming" | "ready" | "failed";
let shared: WarmState = "idle";
const subs = new Set<() => void>();
export const publishWarm = (s: WarmState) => {
  shared = s;
  subs.forEach((f) => f());
};
export const useWarmState = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => shared,
    () => "idle" as WarmState,
  );
