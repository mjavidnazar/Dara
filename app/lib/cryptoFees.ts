import type { Transaction } from "./types";

export type CryptoFeeUnit = "asset" | "base" | "toman";

/**
 * Buy fee of a crypto trade, in the given unit.
 * - "asset": coins kept less than were bought (the fee is paid in the coin itself).
 * - "base": base units (e.g. USDT) added to what leaves the base account.
 * - "toman": toman added to what leaves a toman account.
 * Returns 0 when the trade has no fee in that unit.
 */
export function buyFeeIn(tx: Pick<Transaction, "fee">, unit: CryptoFeeUnit): number {
  const fee = tx.fee;
  if (!fee || fee.unit !== unit) return 0;
  const amount = Number(fee.amount);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}
