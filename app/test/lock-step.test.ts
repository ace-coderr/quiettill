import assert from "node:assert/strict";
import { test } from "node:test";
import { lockStep, planLock } from "../src/lib/lock-step";

const units = (s: string) => {
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
};

test("the step is the smallest round amount that covers the shortfall", () => {
  for (const [shortfall, step] of [
    ["0", "0"],
    ["0.000001", "100"],
    ["48.50", "100"],
    ["100", "100"],
    ["100.000001", "500"],
    ["500", "500"],
    ["500.000001", "1000"],
    ["1000.000001", "5000"],
    ["9999", "10000"],
    ["10000", "10000"],
    ["10000.000001", "20000"],
    ["25000", "30000"],
    ["30000", "30000"],
  ]) assert.equal(lockStep(units(shortfall!)), units(step!), `shortfall ${shortfall}`);
});

test("a negative shortfall locks nothing", () => {
  assert.equal(lockStep(-units("5")), 0n);
});

test("an empty wallet mints and locks the step, never the shortfall", () => {
  assert.deepEqual(planLock(units("48.50"), 0n, 0n), { lock: units("100"), mint: units("100") });
});

test("enough locked dollars: nothing is minted or locked", () => {
  assert.deepEqual(planLock(units("48.50"), units("48.50"), 0n), { lock: 0n, mint: 0n });
  assert.deepEqual(planLock(units("48.50"), units("200"), units("7")), { lock: 0n, mint: 0n });
});

test("some locked dollars: the step covers only the shortfall", () => {
  assert.deepEqual(planLock(units("148.50"), units("60"), 0n), { lock: units("100"), mint: units("100") });
});

test("a wallet with some public dollars mints the whole step, not the difference", () => {
  assert.deepEqual(planLock(units("48.50"), 0n, units("30")), { lock: units("100"), mint: units("100") });
  assert.deepEqual(planLock(units("48.50"), 0n, units("99.999999")), { lock: units("100"), mint: units("100") });
});

test("a wallet that already holds the step in public mints nothing", () => {
  assert.deepEqual(planLock(units("48.50"), 0n, units("100")), { lock: units("100"), mint: 0n });
  assert.deepEqual(planLock(units("48.50"), 0n, units("250.25")), { lock: units("100"), mint: 0n });
});

test("every amount minted or locked is a round step", () => {
  const steps = new Set(["0", "100", "500", "1000", "5000", "10000", "20000", "30000"].map(units));
  for (let i = 0; i < 2000; i++) {
    const amount = BigInt((i * 14_999_981) % 30_000_000_000);
    const locked = BigInt((i * 7_000_003) % 500_000_000);
    const inWallet = BigInt((i * 3_000_017) % 700_000_000);
    const p = planLock(amount, locked, inWallet);
    assert.ok(steps.has(p.lock) && steps.has(p.mint), `not round: ${p.lock} ${p.mint}`);
    assert.ok(locked + p.lock >= amount, "the step must cover the payment");
  }
});
