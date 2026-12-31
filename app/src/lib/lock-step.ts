// Locking test dollars is public: the mint and the lock both show their amount on chain.
// So the app never locks the exact shortfall. It locks the smallest round step that covers it.

const UNIT = 1_000_000n;
const STEPS = [100n, 500n, 1_000n, 5_000n, 10_000n].map((n) => n * UNIT);
const TOP = STEPS[STEPS.length - 1]!;

/** The round amount to lock for a shortfall (6 decimals): 100, 500, 1,000, 5,000, 10,000, then multiples of 10,000. */
export function lockStep(shortfall: bigint): bigint {
  if (shortfall <= 0n) return 0n;
  return STEPS.find((s) => s >= shortfall) ?? ((shortfall + TOP - 1n) / TOP) * TOP;
}

/**
 * What to mint and lock so that `amount` can be paid.
 * @param amount what will be sent, encrypted
 * @param locked the wallet's locked balance, which only its owner can read
 * @param inWallet the wallet's public test dollars, which anyone can read
 * The mint is a whole step or nothing: topping the wallet up by a difference would put an odd number on chain.
 */
export function planLock(amount: bigint, locked: bigint, inWallet: bigint): { lock: bigint; mint: bigint } {
  const lock = lockStep(amount - locked);
  return { lock, mint: inWallet >= lock ? 0n : lock };
}
