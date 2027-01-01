"use client";

import { useEffect } from "react";
import { tidyAddress } from "@/lib/lock";
import { routeAdvice, routeHeadline } from "./QuietRoute";
import { retryQuietRoute, setQuietRoute, useQuietRoute } from "@/lib/route";

/**
 * Shown when an old stored copy of the page keeps refusing direct connections although Quiet Route is off, and, on screens
 * where the route chip is tucked inside the menu, while another exit is being looked for or after the route has failed.
 */
export function RouteNotice() {
  const r = useQuietRoute();
  // After the router has taken over the address: earlier it would put its own copy back.
  useEffect(() => {
    const t = window.setTimeout(tidyAddress, 500);
    return () => window.clearTimeout(t);
  }, []);
  if (!r.stuck) {
    const trying = r.status === "connecting" && r.attempt > 1;
    if (!r.on || (!trying && r.status !== "failed")) return null;
    return (
      <div className="wrap qroute-narrow">
        <div className={`callout ${trying ? "warn" : "bad"}`} role={trying ? "status" : "alert"}>
          {trying ? (
            <p>
              <b>
                Finding a working exit, try {r.attempt} of {r.tries}.
              </b>{" "}
              Nothing is sent until one answers.
            </p>
          ) : (
            <>
              <p>
                <b>{routeHeadline(r)}</b> {routeAdvice(r)}
              </p>
              <p className="row">
                <button type="button" className="btn small" onClick={retryQuietRoute}>
                  {r.lost ? "Switch exit" : "Retry"}
                </button>
                <button type="button" className="btn ghost small" onClick={() => setQuietRoute(false)}>
                  Turn it off
                </button>
              </p>
            </>
          )}
        </div>
      </div>
    );
  }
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
