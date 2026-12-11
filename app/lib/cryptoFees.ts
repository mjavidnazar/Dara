import type { Transaction } from "./types";

export type CryptoFeeUnit = "asset" | "base" | "toman";

/**
 * Fee of a crypto trade in the given unit, or 0 when there is none in that unit.
 * - "asset" (coin fee): already applied to the record itself: the buy keeps fewer coins and the
 *   price per coin is the total paid divided by the coins kept; a sell gives away the coins entered.
 *   Only a legacy buy record (no gross quantity) still has its coin fee subtracted here.
 * - "base" (e.g. USDT): already part of the amount that leaves (buy) or arrives (sell) in the base account.
 * - "toman": already part of the toman amount.
 */
export function tradeFeeIn(tx: Pick<Transaction, "fee">, unit: CryptoFeeUnit): number {
  const fee = tx.fee;
  if (!fee || fee.unit !== unit) return 0;
  const amount = Number(fee.amount);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}
