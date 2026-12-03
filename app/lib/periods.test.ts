import assert from "node:assert/strict";
import test from "node:test";
import { calculatePeriodPerformance, emptyData, metricsAt, stockMetrics } from "./portfolio";
import {
  openPeriod,
  periodDataset,
  proposeCarryOver,
  transactionsInPeriod,
  validatePeriodClose,
  validatePeriodStart,
} from "./periods";
import { sanitizePortfolioData } from "./db";
import type { Asset, PortfolioData, PortfolioPeriod, Transaction } from "./types";

const gold: Asset = {
  id: "asset-gold", name: "طلا", category: "طلا آبشده", unit: "گرم",
  currentPrice: 0, color: "#d97706", createdAt: "2026-01-01T00:00:00.000Z",
};
const coin: Asset = {
  id: "asset-coin", name: "سکه", category: "طلا آبشده", unit: "عدد",
  currentPrice: 0, color: "#f59e0b", createdAt: "2026-01-01T00:00:00.000Z",
};
const bourse: Asset = {
  id: "asset-bourse", name: "بورس", category: "بورس", unit: "سهم",
  currentPrice: 0, color: "#2563eb", createdAt: "2026-01-01T00:00:00.000Z",
};

function buy(id: string, assetId: string, qty: number, unit: number, date: string, extra: Partial<Transaction> = {}): Transaction {
  return {
    id, assetId, type: "buy", quantity: qty, unitPrice: unit, totalPrice: qty * unit,
    date, attachmentIds: [], createdAt: `${date}T00:00:00.000Z`, ...extra,
  };
}

function scenario(): PortfolioData {
  const data = emptyData();
  return {
    ...data,
    assets: [gold, coin, bourse],
    transactions: [
      buy("t-gold", gold.id, 2, 100, "2026-01-10"),
      buy("t-coin", coin.id, 1, 100, "2026-04-15", { purchaseCapitalType: "new_capital" }),
    ],
    prices: [
      { id: "p1", assetId: gold.id, price: 150, date: "2026-03-31" },
      { id: "p2", assetId: gold.id, price: 170, date: "2026-04-30" },
      { id: "p3", assetId: coin.id, price: 120, date: "2026-04-30" },
    ],
    stockOrders: [
      { id: "s-buy", symbol: "فولاد", type: "buy", quantity: 10, unitPrice: 50, totalPrice: 500, date: "2026-02-01" },
    ],
    stockPrices: [
      { id: "sp1", symbol: "فولاد", price: 60, date: "2026-03-31" },
      { id: "sp2", symbol: "فولاد", price: 70, date: "2026-04-30" },
    ],
  };
}

const period1: PortfolioPeriod = {
  id: "period-1", label: "دوره ۱", from: "2026-01-01", to: "2026-03-31", createdAt: "2026-03-31T00:00:00.000Z",
};

test("proposeCarryOver values holdings at the close and skips the Bourse asset row", () => {
  const rows = proposeCarryOver(scenario(), "2026-03-31");
  const goldRow = rows.find((row) => row.key === "asset:asset-gold");
  const stockRow = rows.find((row) => row.key === "stock:فولاد");
  assert.ok(goldRow, "gold should be carried");
  assert.equal(goldRow.quantity, 2);
  assert.equal(goldRow.price, 150);
  assert.ok(stockRow, "stock symbol should be carried");
  assert.equal(stockRow.quantity, 10);
  assert.equal(stockRow.price, 60);
  assert.equal(rows.some((row) => row.key === "asset:asset-bourse"), false);
  assert.equal(rows.some((row) => row.key === "asset:asset-coin"), false, "coin bought after close is not carried");
});

test("carried holdings enter period 2 at break-even and only the in-period result counts", () => {
  const data = scenario();
  const carry = proposeCarryOver(data, "2026-03-31");
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30");
  assert.ok(result);
  assert.equal(result.openingValue, 300 + 600, "opening value is the carried break-even value");
  // gold 2×(170−150)=40, stock 10×(70−60)=100, new coin 1×(120−100)=20
  assert.equal(result.totalProfit, 160);
  // base = carried 900 + new outside purchase 100
  assert.equal(result.totalReturnBase, 1000);
});

test("a purchase paid from another account in the period is not new capital", () => {
  const data = scenario();
  // Gold account pays for a coin in-range: an internal movement, not outside money.
  const internal = buy("t-internal", coin.id, 1, 50, "2026-04-20", { sourceAssetId: gold.id });
  const carry = proposeCarryOver(data, "2026-03-31");
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const result = calculatePeriodPerformance(
    periodDataset({ ...data, transactions: [...data.transactions, internal] }, period2),
    "2026-04-01", "2026-04-30"
  );
  assert.ok(result);
  assert.equal(result.openingValue, 900);
  // Only the outside coin purchase (100) is new money; the internal one adds nothing.
  assert.equal(result.totalReturnBase, 1000);
});

test("editing a carried price changes the entry value and therefore the period profit", () => {
  const data = scenario();
  const carry = proposeCarryOver(data, "2026-03-31").map((row) =>
    row.key === "asset:asset-gold" ? { ...row, price: 140 } : row
  );
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30");
  assert.ok(result);
  assert.equal(result.openingValue, 280 + 600);
  // gold: 2×(170−140)=60 instead of 40
  assert.equal(result.totalProfit, 60 + 100 + 20);
});

test("holdings not listed in the carry-over are excluded from the period", () => {
  const data = scenario();
  const carry = proposeCarryOver(data, "2026-03-31").filter((row) => row.kind === "stock");
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const dataset = periodDataset(data, period2);
  const result = calculatePeriodPerformance(dataset, "2026-04-01", "2026-04-30");
  assert.ok(result);
  assert.equal(result.openingValue, 600);
  assert.equal(result.metrics.find((m) => m.asset.id === "asset-gold")?.quantity ?? 0, 0);
});

test("first period without carry-over keeps the snapshot-based opening", () => {
  const data = { ...scenario(), periods: [period1] };
  const dataset = periodDataset(data, { ...period1, from: "2026-02-01", to: "2026-03-31" });
  assert.equal(dataset, data, "no carry-over means the full history is used unchanged");
});

test("transactions shown for a period are limited to its date range", () => {
  const txs = scenario().transactions;
  const shown = transactionsInPeriod(txs, { id: "p2", label: "", from: "2026-04-01", createdAt: "" });
  assert.deepEqual(shown.map((tx) => tx.id), ["t-coin"]);
});

test("period boundaries are validated", () => {
  const periods: PortfolioPeriod[] = [period1];
  assert.equal(openPeriod(periods), undefined);
  assert.equal(validatePeriodStart(periods, "2026-04-01"), null, "a start after the closed period is valid");
  assert.match(validatePeriodStart(periods, "2026-03-31") ?? "", /بعد/, "overlapping start is rejected");
  const open: PortfolioPeriod[] = [{ ...period1, to: undefined }];
  assert.equal(openPeriod(open)?.id, "period-1");
  assert.match(validatePeriodStart(open, "2026-06-01") ?? "", /ابتدا/, "cannot start while a period is open");
  assert.match(validatePeriodClose(open, "2000-01-01") ?? "", /پیش از/);
  assert.match(validatePeriodClose([], "2026-03-31") ?? "", /بازی/);
});

test("period definitions survive sanitizing and reject malformed entries", () => {
  const raw = {
    ...scenario(),
    periods: [
      period1,
      { id: "bad", from: "not-a-date" },
      { id: "p2", label: "دوره ۲", from: "2026-04-01", carryOver: [{ key: "asset:asset-gold", kind: "asset", assetId: "asset-gold", label: "طلا", quantity: -3, price: 140 }], createdAt: "" },
    ],
  };
  const clean = sanitizePortfolioData(raw);
  assert.ok(clean);
  assert.equal(clean.periods?.length, 2);
  const carried = clean.periods?.find((p) => p.id === "p2")?.carryOver;
  assert.equal(carried?.[0].quantity, 0, "negative quantity is clamped to zero");
});

const copyAsset: Asset = {
  id: "asset-copy", name: "کپی ترید", category: "کپی ترید" as Asset["category"], unit: "دلار",
  currentPrice: 100, color: "#111", createdAt: "2026-01-01T00:00:00.000Z",
  copyUsdBalance: 1000, copyUsdRate: 100, lastValuationAt: "2026-03-20",
};

function copyScenario(): PortfolioData {
  return {
    ...emptyData(),
    assets: [copyAsset],
    transactions: [
      { id: "cb1", assetId: copyAsset.id, type: "buy", quantity: 1200, unitPrice: 90, totalPrice: 108000, date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T00:00:00.000Z" },
    ],
  };
}

test("copy-trade carry: the edited transferred balance is what the period opens with", () => {
  const data = copyScenario();
  const rows = proposeCarryOver(data, "2026-03-31");
  assert.equal(rows[0].quantity, 1000, "snapshot balance is proposed");
  assert.equal(rows[0].price, 100, "snapshot rate is proposed");
  const edited = rows.map((row) => ({ ...row, quantity: 900 }));
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: edited, createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30", edited);
  assert.ok(result);
  assert.equal(result.openingValue, 90000, "opening follows the edited balance, not the snapshot");
  const copy = result.metrics.find((m) => m.asset.id === copyAsset.id);
  assert.ok(copy);
  assert.equal(copy.marketValue, 100000, "closing uses the current snapshot");
  assert.equal(copy.usdProfit, 100, "tether profit: closing 1000 USD − carried 900 USD, no in-range flows");
  assert.equal(copy.totalProfit, 10000, "difference between closing and break-even opening is the period profit");
  assert.equal(copy.averageCost, 100, "break-even price per unit is the edited rate, not the earlier purchase rate");
});

test("copy-trade carry: an account with no carry-over starts from zero in the period", () => {
  const data = copyScenario();
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: [], createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30", []);
  assert.ok(result);
  assert.equal(result.openingValue, 0);
});

test("renamed periods keep their label through sanitizing", () => {
  const clean = sanitizePortfolioData({ ...scenario(), periods: [{ ...period1, label: "دورهٔ تابستان" }] });
  assert.equal(clean?.periods?.[0].label, "دورهٔ تابستان");
});

test("asset card average purchase cost comes from full history while break-even drives the period", () => {
  const data = scenario();
  const carry = proposeCarryOver(data, "2026-03-31").map((row) =>
    row.key === "asset:asset-gold" ? { ...row, price: 150 } : row
  );
  // Gold was bought at 100 before the period; break-even is the carried 150.
  const historical = metricsAt(data.assets, data.transactions, data.prices, "2026-04-30", undefined, false)
    .find((m) => m.asset.id === "asset-gold");
  assert.ok(historical);
  assert.equal(historical.averageCost, 100, "recorded purchase average, before the period");
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30", carry);
  const gold = result?.metrics.find((m) => m.asset.id === "asset-gold");
  assert.ok(gold);
  assert.equal(gold.averageCost, 150, "period break-even price per unit");
  assert.equal(gold.totalProfit, 2 * (170 - 150), "profit is measured from break-even, not from the recorded purchase");
});

test("a purchase inside a carried period moves the break-even and the recorded average", () => {
  const data: PortfolioData = {
    ...scenario(),
    transactions: [
      ...scenario().transactions,
      { id: "t-gold-2", assetId: gold.id, type: "buy", quantity: 1, unitPrice: 180, totalPrice: 180, date: "2026-04-15", attachmentIds: [], createdAt: "2026-04-15T00:00:00.000Z" },
    ],
  };
  const carry = proposeCarryOver(scenario(), "2026-03-31").map((row) =>
    row.key === "asset:asset-gold" ? { ...row, price: 150 } : row
  );
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30", carry);
  const gold2 = result?.metrics.find((m) => m.asset.id === "asset-gold");
  assert.ok(gold2);
  assert.equal(gold2.quantity, 3);
  // break-even: (2×150 carried + 1×180 bought) / 3
  assert.equal(Math.round(gold2.averageCost), 160);
  // recorded purchase average over the full history up to the period end: (2×100 + 180)/3
  const recorded = metricsAt(data.assets, data.transactions, data.prices, "2026-04-30", undefined, false)
    .find((m) => m.asset.id === "asset-gold");
  assert.ok(recorded);
  assert.equal(Math.round(recorded.averageCost), 127);
  // profit from break-even: 3×170 − (300 + 180)
  assert.equal(gold2.totalProfit, 30);
});

test("a Bourse purchase inside a carried period moves the symbol break-even and recorded average", () => {
  const base = scenario();
  const data: PortfolioData = {
    ...base,
    stockOrders: [
      ...base.stockOrders,
      { id: "s-buy-2", symbol: "فولاد", type: "buy", quantity: 5, unitPrice: 80, totalPrice: 400, date: "2026-04-10" },
    ],
  };
  const carry = proposeCarryOver(base, "2026-03-31");
  const period2: PortfolioPeriod = { id: "period-2", label: "دوره ۲", from: "2026-04-01", carryOver: carry, createdAt: "" };
  const result = calculatePeriodPerformance(periodDataset(data, period2), "2026-04-01", "2026-04-30", carry);
  const steel = result?.stockMetrics.find((m) => m.symbol === "فولاد");
  assert.ok(steel);
  assert.equal(steel.quantity, 15);
  // break-even: (10×60 carried + 5×80 bought) / 15
  assert.equal(Math.round(steel.average), 67);
  const recorded = stockMetrics(data.stockOrders, data.stockPrices, data.stockDividends, undefined, "2026-04-30")
    .find((m) => m.symbol === "فولاد");
  assert.ok(recorded);
  // recorded: (10×50 + 5×80) / 15
  assert.equal(Math.round(recorded.average), 60);
});
