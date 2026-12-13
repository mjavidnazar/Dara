import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCapital } from "./capitalReport";
import {
  buildPurchaseFundingAllocation,
  calculatePeriodPerformance,
  copyBalanceSnapshots,
  emptyData,
  metricsAt,
} from "./portfolio";
import type { Asset, PortfolioData, PortfolioPeriod, Transaction } from "./types";

const copy: Asset = {
  id: "copy", name: "کپی ترید", category: "کپی ترید", unit: "دلار", currentPrice: 300, copyUsdRate: 300,
  copyUsdBalance: 900, lastValuationAt: "2026-12-10", color: "#25c", createdAt: "2026-01-01",
};
const copyTx = (id: string, date: string, amount: number): Transaction => ({
  id, assetId: copy.id, type: "buy", quantity: amount, unitPrice: 200, totalPrice: amount * 200,
  date, createdAt: `${date}T10:00:00Z`, attachmentIds: [], kind: "opening_capital",
});
const transactions = [copyTx("c1", "2026-01-05", 1000)];
const d: PortfolioData = { ...emptyData(), assets: [copy], transactions };

test("a recorded copy balance is used for its date instead of the deposit approximation", () => {
  const snapshots = [{ assetId: copy.id, date: "2026-11-22", balance: 400, rate: 250 }];
  const past = metricsAt(d.assets, d.transactions, d.prices, "2026-11-22", undefined, false, snapshots)[0];
  assert.equal(past.quantity, 400);
  assert.equal(past.marketValue, 400 * 250);
});

test("the current copy snapshot still wins when it is newer than the recorded one", () => {
  const snapshots = [{ assetId: copy.id, date: "2026-11-22", balance: 400, rate: 250 }];
  const today = metricsAt(d.assets, d.transactions, d.prices, "2026-12-13", undefined, true, snapshots)[0];
  assert.equal(today.quantity, 900);
  assert.equal(today.marketValue, 900 * 300);
});

test("without any recorded snapshot the deposit-based approximation is unchanged", () => {
  const past = metricsAt(d.assets, d.transactions, d.prices, "2026-02-01", undefined, false, [])[0];
  assert.equal(past.quantity, 1000);
});

test("each period keeps its own copy balance: the first closes on its balance, the next opens on its carry-over", () => {
  const first: PortfolioPeriod = { id: "p1", label: "اول", from: "2026-01-01", to: "2026-11-22", createdAt: "2026-11-22" };
  const second: PortfolioPeriod = {
    id: "p2", label: "دوم", from: "2026-11-23", createdAt: "2026-11-23",
    carryOver: [{ key: "asset:copy", kind: "asset", assetId: copy.id, label: copy.name, quantity: 400, price: 250 }],
  };
  const withPeriods: PortfolioData = { ...d, periods: [first, second] };
  const closeFirst = calculatePeriodPerformance(withPeriods, first.from, first.to!, undefined);
  const openSecond = calculatePeriodPerformance(withPeriods, second.from, "2026-12-13", second.carryOver);
  assert.ok(closeFirst && openSecond);
  const firstCopy = closeFirst.metrics.find((item) => item.asset.id === copy.id);
  assert.equal(firstCopy?.quantity, 1000);
  assert.equal(openSecond.openingValue, 400 * 250);
});

test("copyBalanceSnapshots dates each carry-over balance on the first day of its period", () => {
  const second: PortfolioPeriod = {
    id: "p2", label: "دوم", from: "2026-11-23", createdAt: "x",
    carryOver: [{ key: "asset:copy", kind: "asset", assetId: copy.id, label: copy.name, quantity: 400, price: 250 }],
  };
  assert.deepEqual(copyBalanceSnapshots([second]), [{ assetId: copy.id, date: "2026-11-23", balance: 400, rate: 250 }]);
});

test("a cash account with interest but no cost basis is not shown as 100% profit", () => {
  const cash: Asset = { id: "hami", name: "صندوق حامی", category: "صندوق درآمد ثابت", currentPrice: 1, color: "#184", createdAt: "2026-01-01" };
  const deposit: Transaction = {
    id: "dep", assetId: cash.id, type: "buy", quantity: 1000, unitPrice: 1, totalPrice: 1000,
    date: "2026-01-02", createdAt: "2026-01-02T10:00:00Z", attachmentIds: [], kind: "opening_capital",
  };
  const interest: Transaction = {
    id: "int", assetId: cash.id, type: "buy", quantity: 100, unitPrice: 1, totalPrice: 100,
    date: "2026-02-02", createdAt: "2026-02-02T10:00:00Z", attachmentIds: [], kind: "interest",
  };
  const m = metricsAt([cash], [deposit, interest], [], "2026-03-01", undefined, false)[0];
  assert.ok(m.totalProfit > 0);
  assert.ok(m.profitPercent < 100, `profit percent should not be 100, got ${m.profitPercent}`);
  assert.ok(m.profitPercent > 0);
});

test("a stale price is shown as advisory and does not block the capital report", () => {
  const bank: Asset = { id: "bank", name: "بانک", category: "نقد", currentPrice: 1, color: "#888", createdAt: "2026-01-01" };
  const old: Asset = { id: "old", name: "سیگار", category: "سایر", unit: "باکس", currentPrice: 10, color: "#963", createdAt: "2026-01-01" };
  const cashIn: Transaction = {
    id: "in", assetId: bank.id, type: "buy", quantity: 1000, unitPrice: 1, totalPrice: 1000,
    date: "2026-01-02", createdAt: "2026-01-02T10:00:00Z", attachmentIds: [], kind: "opening_capital",
  };
  const goods: Transaction = {
    id: "g", assetId: old.id, type: "buy", quantity: 10, unitPrice: 100, totalPrice: 1000,
    date: "2026-01-03", createdAt: "2026-01-03T10:00:00Z", attachmentIds: [], kind: "opening_capital",
  };
  const dataset: PortfolioData = {
    ...emptyData(), assets: [bank, old], transactions: [cashIn, goods],
    prices: [{ id: "old-price", assetId: old.id, price: 10, date: "2026-01-10" }],
  };
  const asOf = "2026-12-13";
  const funding = buildPurchaseFundingAllocation(dataset.assets, dataset.transactions, [], asOf).byPurchase;
  const metrics = metricsAt(dataset.assets, dataset.transactions, dataset.prices, asOf, funding);
  const value = metrics.reduce((sum, item) => sum + item.marketValue, 0);
  const profit = metrics.reduce((sum, item) => sum + item.totalProfit, 0);
  const report = analyzeCapital(dataset, value, profit, asOf);
  const stale = report.issues.find((issue) => issue.id === `stale-${old.id}`);
  assert.ok(stale, "the stale price is still reported");
  assert.equal(stale.advisory, true);
  assert.equal(report.isReliable, true);
});
