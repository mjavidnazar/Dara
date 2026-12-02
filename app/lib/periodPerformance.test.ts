import assert from "node:assert/strict";
import test from "node:test";
import { calculatePeriodPerformance, emptyData } from "./portfolio";
import type { Asset, PortfolioData, PriceHistory, StockOrder, StockPrice, Transaction } from "./types";

const coin: Asset = {
  id: "asset-coin", name: "سکه", category: "طلا" as Asset["category"], unit: "عدد",
  currentPrice: 0, color: "#d97706", createdAt: "2026-01-01T00:00:00.000Z",
};
const coinTxs: Transaction[] = [
  { id: "c1", assetId: coin.id, type: "buy", quantity: 2, unitPrice: 100, totalPrice: 200, date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T00:00:00.000Z" },
  { id: "c2", assetId: coin.id, type: "buy", quantity: 1, unitPrice: 130, totalPrice: 130, date: "2026-02-10", attachmentIds: [], createdAt: "2026-02-10T00:00:00.000Z" },
];
const coinPrices: PriceHistory[] = [
  { id: "p-open", assetId: coin.id, price: 120, date: "2026-01-31" },
  { id: "p-close", assetId: coin.id, price: 150, date: "2026-02-28" },
  { id: "p-future", assetId: coin.id, price: 999, date: "2026-03-05" },
];
const stockOrders: StockOrder[] = [
  { id: "s1", symbol: "الف", type: "buy", quantity: 2, unitPrice: 100, totalPrice: 200, date: "2026-01-05" },
];
const stockPrices: StockPrice[] = [
  { id: "sp-open", symbol: "الف", price: 110, date: "2026-01-31" },
  { id: "sp-close", symbol: "الف", price: 130, date: "2026-02-28" },
];

function portfolio(parts: Partial<PortfolioData> = {}): PortfolioData {
  return { ...emptyData(), assets: [coin], transactions: coinTxs, prices: coinPrices,
    stockOrders: [], stockPrices: [], stockDividends: [], ...parts };
}

test("non-stock period: opening snapshot from full history, closing at range end, future prices ignored", () => {
  const result = calculatePeriodPerformance(portfolio(), "2026-02-01", "2026-02-28");
  assert.ok(result);
  assert.equal(result.openingDate, "2026-01-31");
  // Opening: 2 coins × 120 = 240 value against 200 cost → profit 40.
  // Closing: 3 coins × 150 = 450 value against 330 cost → profit 120.
  const coinMetric = result.metrics.find((m) => m.asset.id === coin.id);
  assert.ok(coinMetric);
  assert.equal(coinMetric.marketValue, 450);
  assert.equal(coinMetric.totalProfit, 80, "period profit = closing profit − opening profit");
  // Base = opening value 240 + in-range outside purchase 130 = 370.
  assert.equal(coinMetric.returnCapitalBase, 370);
  assert.ok(Math.abs(coinMetric.profitPercent - (80 / 370) * 100) < 1e-9, "simple, non-annualized return");
  assert.equal(result.totalProfit, 80);
  assert.equal(result.totalReturnBase, 370);
});

test("stock period: bourse profit is the snapshot delta; activity outside the range does not count", () => {
  const data = portfolio({ assets: [], transactions: [], prices: [], stockOrders, stockPrices });
  const result = calculatePeriodPerformance(data, "2026-02-01", "2026-02-28");
  assert.ok(result);
  // Opening: 2 shares × 110 = 220 against 200 cost → 20. Closing: 2 × 130 = 260 → 60.
  assert.equal(result.stockSummary.toDateProfit, 40);
  assert.equal(result.stockSummary.currentValue, 260, "end-of-range value snapshot");
  assert.equal(result.stockSummary.returnCapitalBase, 220, "opening value, no in-range purchases");
  assert.ok(Math.abs(result.stockSummary.toDateReturnPercent - (40 / 220) * 100) < 1e-9);
  assert.equal(result.openingValue, 220);
});

test("combined total uses opening value plus confirmed in-range capital as the base", () => {
  const data = portfolio({ stockOrders, stockPrices });
  const result = calculatePeriodPerformance(data, "2026-02-01", "2026-02-28");
  assert.ok(result);
  assert.equal(result.totalProfit, 120, "coin 80 + stock 40");
  assert.equal(result.openingValue, 460, "coin 240 + stock 220");
  assert.equal(result.totalReturnBase, 590, "460 opening + 130 in-range coin purchase");
});

test("a range starting on the first recorded day has no opening position", () => {
  const result = calculatePeriodPerformance(portfolio(), "2026-01-01", "2026-01-31");
  assert.ok(result);
  const coinMetric = result.metrics.find((m) => m.asset.id === coin.id);
  assert.ok(coinMetric);
  assert.equal(coinMetric.returnCapitalBase, 200, "in-range gross purchases form the base when opening value is zero");
});

test("invalid ranges return null", () => {
  assert.equal(calculatePeriodPerformance(portfolio(), "2026-03-01", "2026-02-01"), null);
  assert.equal(calculatePeriodPerformance(portfolio(), "", "2026-02-01"), null);
});
