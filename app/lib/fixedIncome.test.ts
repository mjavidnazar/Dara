import assert from "node:assert/strict";
import test from "node:test";
import { emptyData, metricsAt, stockMetrics, syncStockCashTransfers } from "./portfolio";
import { markFixedIncomeSymbol, migrateFixedIncomeStocks, stockOrderKey } from "./fixedIncome";
import { sanitizePortfolioData } from "./db";
import type { PortfolioData } from "./types";

const DARIC_KEY = "2026-11-30|buy|داریک|227554|4393.2|1000058866.9";

function scenario(): PortfolioData {
  const base = emptyData();
  const hami = { id: "asset-hami", name: "صندوق درآمد ثابت حامی", category: "صندوق درآمد ثابت", currentPrice: 1, color: "#0f766e", createdAt: "2026-07-31", annualInterestRate: 0 };
  const steel = { id: "asset-steel", name: "فولاد", category: "بورس", currentPrice: 0, color: "#000", createdAt: "2026-07-31" };
  const data: PortfolioData = {
    ...base,
    assets: [hami, steel],
    transactions: [
      { id: "hami-deposit-1", assetId: "asset-hami", type: "buy", quantity: 2_000_000_000, unitPrice: 1, totalPrice: 2_000_000_000, date: "2026-11-01", attachmentIds: [], kind: "capital_in", createdAt: "2026-11-01" },
    ],
    stockOrders: [
      { id: "so-daric", symbol: "داریک", type: "buy", quantity: 227554, unitPrice: 4393.2, totalPrice: 1000058866.9, date: "2026-11-30", sourceKey: DARIC_KEY },
      { id: "so-steel", symbol: "فولاد", type: "buy", quantity: 10, unitPrice: 100, totalPrice: 1000, date: "2026-11-02" },
    ],
    stockPrices: [{ id: "sp-daric", symbol: "داریک", price: 4405.4, date: "2026-12-03" }],
  };
  // Generated Hami settlement row, as the app creates it for a Bourse buy.
  return { ...data, transactions: syncStockCashTransfers(data.transactions, data.stockOrders, data.assets) };
}

test("Daric leaves Bourse and becomes a NAV-valued asset with its purchase", () => {
  const { data, movedCount } = markFixedIncomeSymbol(scenario(), "داریک");
  assert.equal(movedCount, 1);
  assert.equal(data.stockOrders.some((o) => o.symbol === "داریک"), false);
  assert.equal(data.stockPrices.some((p) => p.symbol === "داریک"), false);
  assert.equal(data.stockOrders.some((o) => o.symbol === "فولاد"), true, "other symbols untouched");

  const asset = data.assets.find((a) => a.symbol === "داریک");
  assert.ok(asset, "asset created");
  assert.equal(asset.category, "صندوق سرمایه‌گذاری", "not the accrual category");
  assert.equal(asset.currentPrice, 4405.4);

  const trade = data.transactions.find((t) => t.assetId === asset.id && t.kind === "trade");
  assert.ok(trade);
  assert.equal(trade.quantity, 227554);
  assert.ok(Math.abs(trade.unitPrice - 1000058866.9 / 227554) < 1e-6, "unit cost includes commission");
  assert.equal(trade.totalPrice, 1000058866.9);
});

test("valuation is units × NAV, and the Hami withdrawal is not lost", () => {
  const before = scenario();
  const { data } = markFixedIncomeSymbol(before, "داریک");
  const asset = data.assets.find((a) => a.symbol === "داریک")!;
  const metric = metricsAt(data.assets, data.transactions, data.prices, "2026-12-03")
    .find((m) => m.asset.id === asset.id);
  assert.ok(metric);
  assert.ok(Math.abs(metric.marketValue - 227554 * 4405.4) < 1, `value ${metric.marketValue}`);

  // The Hami withdrawal must survive a later sync, which deletes generated rows without an order.
  const resynced = syncStockCashTransfers(data.transactions, data.stockOrders, data.assets);
  const kept = resynced.find((t) => t.id === "fixed-income-cash-hami-stock-buy-so-daric");
  assert.ok(kept, "settlement row kept after sync");
  assert.equal(kept.assetId, "asset-hami");
  assert.equal(kept.type, "sell");
  assert.equal(kept.totalPrice, 1000058866.9);
  assert.equal(kept.notes?.includes(`[${DARIC_KEY}]`), true, "re-import dedupe key kept");
});

test("migration is idempotent and the Bourse no longer lists Daric", () => {
  const once = markFixedIncomeSymbol(scenario(), "داریک").data;
  const again = migrateFixedIncomeStocks(once);
  assert.equal(again.movedCount, 0);
  assert.deepEqual(again.data, once);
  const bourse = stockMetrics(once.stockOrders, once.stockPrices, once.stockDividends, undefined, "2026-12-03");
  assert.equal(bourse.some((m) => m.symbol === "داریک"), false);
});

test("re-imported Bourse rows are recognised as moved, and the key matches the importer", () => {
  const { data } = markFixedIncomeSymbol(scenario(), "داریک");
  const keys = data.transactions.map((t) => t.notes?.match(/\[(.+)\]$/)?.[1]).filter(Boolean);
  assert.ok(keys.includes(DARIC_KEY));
  assert.equal(stockOrderKey({ date: "2026-11-30", type: "buy", symbol: "داریک", quantity: 227554, unitPrice: 4393.2, totalPrice: 1000058866.9 }), DARIC_KEY);
});

test("the designation survives sanitizing and is only stored once", () => {
  const { data } = markFixedIncomeSymbol(scenario(), "داریک");
  const again = markFixedIncomeSymbol(data, "داریک");
  assert.deepEqual(again.data.settings.fixedIncomeSymbols, ["داریک"]);
  const restored = sanitizePortfolioData(JSON.parse(JSON.stringify({ ...data, settings: { ...data.settings, fixedIncomeSymbols: ["داریک", " ", 3] } })));
  assert.deepEqual(restored?.settings.fixedIncomeSymbols, ["داریک"]);
});
