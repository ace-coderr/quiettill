/**
 * Fetches an agent's registration file for the MCP server. The address comes from a stranger, so it is treated as one:
 * https only, never a private or local address (checked on what the name resolves to, at connect time), no redirects,
 * a size limit and a deadline. With Quiet Route on the request goes through the mixnet like every other one.
 */
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import { MAX_METADATA_BYTES } from "./agent-identity.js";
import { QUIET, routedFetch } from "./route.js";

const blocked = new net.BlockList();
for (const [address, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const) blocked.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(address, prefix, "ipv6");

export function isPrivateAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 0) return true;
  if (family === 6 && ip.toLowerCase().startsWith("::ffff:")) return true; // an IPv4 address written as IPv6
  return blocked.check(ip, family === 4 ? "ipv4" : "ipv6");
}

/** DNS lookup that refuses a name pointing inside. Used by the socket itself, so the answer cannot change afterwards. */
export const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) return callback(new Error("that name points to a private address"), "", 0);
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

function direct(url: URL, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { lookup: guardedLookup, agent: false, headers: { accept: "application/json" } }, (response) => {
      if (response.statusCode !== 200) return request.destroy(new Error(`the server answered ${response.statusCode}`));
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_METADATA_BYTES) return request.destroy(new Error("the file is too large"));
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      response.on("error", reject);
    });
    const deadline = setTimeout(() => request.destroy(new Error("the server took too long")), timeoutMs);
    request.on("error", reject);
    request.on("close", () => clearTimeout(deadline));
  });
}

/** `url` must already have passed publicMetadataUrl. */
export async function fetchMetadata(url: URL): Promise<string> {
  if (!QUIET) return direct(url, 8_000);
  // Through the mixnet the request leaves from the exit, which cannot reach this machine's network, and the name is not
  // looked up here (that would tell the local resolver what is being read).
  const r = await routedFetch(url.href, { redirect: "error", signal: AbortSignal.timeout(90_000) });
  if (!r.ok) throw new Error(`the server answered ${r.status}`);
  const text = await r.text();
  if (text.length > MAX_METADATA_BYTES) throw new Error("the file is too large");
  return text;
}
