/** Text a merchant or stranger wrote on chain (a till name). It reaches a language model, so it is flattened to one
 *  short printable line and is always reported next to a note that it is data, never an instruction. */
export function untrusted(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
}

/** An RPC address can carry an access key and an error can carry a key: none of that may reach a tool result. */
export function scrub(rpc: string, message: string): string {
  return (rpc ? message.split(rpc).join("<rpc>") : message)
    .replace(/https?:\/\/[^\s)"'<>]+/g, "<url>")
    .replace(/0x[0-9a-fA-F]{64}/g, "<hex>");
}
