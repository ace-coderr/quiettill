"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { Pill } from "./ui";
import { usePc } from "@/lib/chain-read";
import { useQuietRoute } from "@/lib/route";
import { IDENTITY_CAVEAT, IDENTITY_REGISTRY, MAX_METADATA_BYTES, OWN_METADATA_ORIGIN, findAgent, readProfile, type Profile } from "@/lib/agent-identity";
import { EXPLORER } from "@/lib/consts";

type Identity = { registered: false } | ({ registered: true; agentId: string } & Profile);

/** The file is written by a stranger: no cookies, no referrer, no redirects, a deadline and a size limit. */
async function fetchText(url: URL, timeoutMs: number): Promise<string> {
  const r = await fetch(url.href, { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  const reader = r.body?.getReader();
  if (!reader) {
    const text = await r.text();
    if (text.length > MAX_METADATA_BYTES) throw new Error("too large");
    return text;
  }
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_METADATA_BYTES) {
      await reader.cancel();
      throw new Error("too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Who is asking, according to the ERC-8004 registry. QuietTill's own files are read directly. A file on somebody else's
 * server is read through the mixnet when Quiet Route is on; when it is off, only if the person asks for it, because the
 * request would show that server their network address.
 */
export function AgentIdentity({ address }: { address: Address }) {
  const pc = usePc();
  const quiet = useQuietRoute();
  const [asked, setAsked] = useState(false);
  const loadForeign = quiet.on || asked;

  const q = useQuery({
    queryKey: ["agent-identity", address.toLowerCase(), loadForeign],
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<Identity> => {
      const found = await findAgent(pc as never, address);
      if (!found) return { registered: false };
      const profile = await readProfile(
        found,
        (url) => fetchText(url, quiet.on ? 60_000 : 8_000),
        (url) => loadForeign || url.origin === OWN_METADATA_ORIGIN,
      );
      return { registered: true, agentId: String(found.agentId), ...profile };
    },
  });

  if (q.isPending) return <span className="small muted">Checking for an agent identity…</span>;
  if (q.isError)
    return (
      <span className="agent">
        <span className="small muted">The identity registry could not be read, so it is not known whether this address is registered.</span>
        <button className="btn ghost small" type="button" onClick={() => void q.refetch()}>
          Try again
        </button>
      </span>
    );

  const id = q.data;
  return (
    <span className="agent">
      {!id.registered ? (
        <Pill tone="idle">Unregistered address</Pill>
      ) : (
        <>
          {id.name && <b className="agent-name">{id.name}</b>}
          <span>
            Agent #{id.agentId} ·{" "}
            <a href={`${EXPLORER}/nft/${IDENTITY_REGISTRY}/${id.agentId}`} target="_blank" rel="noreferrer">
              View on the explorer
            </a>
          </span>
          {id.nameState === "unlisted" && <span className="small muted">No name shown: the file this identity points to does not list this agent id.</span>}
          {id.nameState === "unreadable" && <span className="small muted">Its name could not be read.</span>}
          {id.nameState === "deferred" && (
            <>
              <span className="small muted">
                Its name is kept on <span className="mono">{id.host}</span>. Loading it shows that server your network address.
              </span>
              <button className="btn ghost small" type="button" onClick={() => setAsked(true)}>
                Load the name
              </button>
            </>
          )}
        </>
      )}
      <span className="small muted">{IDENTITY_CAVEAT}</span>
    </span>
  );
}
