"use client";

import { useWarmState } from "@/lib/warm";

/** A thin status line for phones, placed under a page header. It shows only while the engine is warming, and CSS shows it under 640px only. */
export function WarmLine() {
  if (useWarmState() !== "warming") return null;
  return (
    <p className="warmline" role="status">
      <span className="dot-live" />
      Preparing encryption…
    </p>
  );
}
