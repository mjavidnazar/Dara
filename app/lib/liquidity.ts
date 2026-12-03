import type { Asset, AssetMetric } from "./types";
import { assetDisplayName, assetMode, normalizeSymbol } from "./portfolio";

export interface LiquidBalance {
  id: string;
  label: string;
  value: number;
}

/**
 * Cash and fixed-income balances that count as available liquidity: cash-mode
 * accounts (bank, Valex, Hami, Kian, deposit-certificate ledger) plus assets
 * linked to a Bourse symbol that is a fixed-income fund. Zero balances are dropped.
 */
export function liquidBalances(
  metrics: AssetMetric[],
  fixedIncomeSymbols: string[] = []
): LiquidBalance[] {
  const fixed = new Set(fixedIncomeSymbols.map((s) => normalizeSymbol(s)).filter(Boolean));
  const isLiquid = (asset: Asset) =>
    assetMode(asset) === "cash" || (Boolean(asset.symbol) && fixed.has(normalizeSymbol(asset.symbol)));

  return metrics
    .filter((m): m is AssetMetric & { asset: Asset } => Boolean(m.asset) && isLiquid(m.asset))
    .map((m) => ({ id: m.asset.id, label: assetDisplayName(m.asset), value: m.marketValue || 0 }))
    .filter((item) => Math.abs(item.value) >= 0.5);
}
