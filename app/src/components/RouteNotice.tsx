"use client";

import { useEffect } from "react";
import { tidyAddress } from "@/lib/lock";
import { useQuietRoute } from "@/lib/route";

/** Shown only when an old stored copy of the page keeps refusing direct connections although Quiet Route is off. */
export function RouteNotice() {
  const { stuck } = useQuietRoute();
  // After the router has taken over the address: earlier it would put its own copy back.
  useEffect(() => {
    const t = window.setTimeout(tidyAddress, 500);
    return () => window.clearTimeout(t);
  }, []);
  if (!stuck) return null;
  return (
    <div className="wrap" style={{ paddingTop: 16 }}>
      <div className="callout bad" role="alert">
        <p>
          <b>Your browser is still blocking this page from reading the chain.</b> Quiet Route is off, but an old copy of the page has its lock on, and loading a fresh copy did not clear it. Close every QuietTill tab and open the site again. If that does not help, clear this site&apos;s data in your browser settings. Your wallet and your money are not affected.
        </p>
      </div>
    </div>
  );
}
