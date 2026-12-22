import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, encodeAbiParameters, http, parseAbiParameters } from "viem";
import { bscTestnet } from "viem/chains";
import { findAgent } from "../src/lib/agent-identity";
import { createRouter, type Fetch } from "../src/lib/route-core";

const WHO = "0x61F065409E0246c985219D05A157404a26d551b0";

/** The identity lookup as the app runs it: a viem client whose every request goes through the route. */
function setup(on: boolean, tunnel: "up" | "down", answer: readonly [boolean, bigint, boolean, string]) {
  const sent: { direct: number; mixed: number } = { direct: 0, mixed: 0 };
  const reply = async (init?: RequestInit) => {
    const call = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: call.id, result: encodeAbiParameters(parseAbiParameters("bool, uint256, bool, string"), answer) }), { headers: { "content-type": "application/json" } });
  };
  const nativeFetch: Fetch = async (_i, init) => (sent.direct++, reply(init));
  const router = createRouter({
    isOn: () => on,
    nativeFetch,
    getMix: async () => {
      if (tunnel === "down") throw new Error("no tunnel");
      return async (_i, init) => (sent.mixed++, reply(init));
    },
  });
  const client = createPublicClient({ chain: bscTestnet, transport: http("https://rpc.example.org", { fetchFn: router.routedFetch, retryCount: 0 }) });
  return { client, sent };
}

test("found, with Quiet Route on, through the mixnet in one call", async () => {
  const { client, sent } = setup(true, "up", [true, 3331n, false, "data:,x"]);
  assert.deepEqual(await findAgent(client as never, WHO), { agentId: 3331n, uri: "data:,x", uriTooLong: false });
  assert.deepEqual(sent, { direct: 0, mixed: 1 });
});

test("not found, with Quiet Route off, is a direct call", async () => {
  const { client, sent } = setup(false, "up", [false, 0n, false, ""]);
  assert.equal(await findAgent(client as never, WHO), null);
  assert.deepEqual(sent, { direct: 1, mixed: 0 });
});

test("Quiet Route on and no tunnel: the lookup fails and nothing is sent", async () => {
  const { client, sent } = setup(true, "down", [false, 0n, false, ""]);
  await assert.rejects(findAgent(client as never, WHO));
  assert.deepEqual(sent, { direct: 0, mixed: 0 });
});
