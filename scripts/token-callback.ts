/**
 * Which transfer callback does a confidential token use? TillRouter and TillCredit answer it with an `ebool`, and the
 * token refunds when the answer is false. OpenZeppelin confidential contracts v0.6.0-rc.0 changes that
 * (https://github.com/OpenZeppelin/openzeppelin-confidential-contracts/pull/492): the callback returns a `bytes4`
 * selector, there is no automatic refund, and a transfer to an `ebool` receiver reverts.
 *
 * The function selector and interface id did not change, so the token cannot be asked. The check reads its code
 * instead: the ebool version compiles in the error below, which the new version removed. Proxies are followed. It
 * fails closed: anything that cannot be confirmed as the ebool version stops the deploy.
 */
import { getAddress, toFunctionSelector, type Address, type Hex, type PublicClient } from "viem";

const EBOOL_MARKER = toFunctionSelector("ERC7984UtilsUnauthorizedUseOfEncryptedAmount(bytes32,address)").slice(2);
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const BEACON_SLOT = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";

async function addressInSlot(client: PublicClient, address: Address, slot: Hex): Promise<Address | null> {
  const word = await client.getStorageAt({ address, slot });
  if (!word || BigInt(word) === 0n) return null;
  return getAddress(`0x${word.slice(-40)}`);
}

/** The contract whose code runs when `token` is called: itself, or what an EIP-1967 proxy or beacon points to. */
async function implementationOf(client: PublicClient, token: Address): Promise<Address> {
  const direct = await addressInSlot(client, token, IMPLEMENTATION_SLOT);
  if (direct) return direct;
  const beacon = await addressInSlot(client, token, BEACON_SLOT);
  if (!beacon) return token;
  return (await client.readContract({
    address: beacon,
    abi: [{ type: "function", name: "implementation", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }],
    functionName: "implementation",
  })) as Address;
}

/** Throws, with what to do about it, unless the token is the ebool version. */
export async function requireEboolCallback(client: PublicClient, token: Address): Promise<Address> {
  const impl = await implementationOf(client, token);
  const code = await client.getCode({ address: impl });
  if (!code || !code.toLowerCase().includes(EBOOL_MARKER)) {
    throw new Error(
      `Token ${token}: could not confirm that it uses the ebool transfer callback that TillRouter and TillCredit are written for. ` +
        "Newer OpenZeppelin confidential tokens (v0.6.0-rc.0 on) expect a bytes4 selector and no longer refund, so every payment to these contracts would revert. " +
        "Nothing was sent. See the mainnet section of the README.",
    );
  }
  return impl;
}
