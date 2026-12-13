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

/**
 * Fee amount in the chosen unit. A percent is taken of the quantity and valued in that unit:
 * 1% of 100 USDT is 1 USDT; 1% of 2 grams at 25,000,000 toman is 500,000 toman.
 */
export function resolveFeeAmount(input: {
  typed: number;
  percent: boolean;
  quantity: number;
  unitPriceInFeeUnit: number;
}): number {
  const typed = Number.isFinite(input.typed) ? Math.max(0, input.typed) : 0;
  if (!input.percent) return typed;
  const quantity = Number.isFinite(input.quantity) ? Math.max(0, input.quantity) : 0;
  const price = Number.isFinite(input.unitPriceInFeeUnit) ? Math.max(0, input.unitPriceInFeeUnit) : 0;
  return (typed / 100) * quantity * price;
}
