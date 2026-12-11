import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCapital } from "./capitalReport";
import { upsertTransaction } from "./transactionLinks";
import { baseUnitAverageTomanRate, exactQuantityText, formatUnitPrice, isCurrencyUnitAsset, marketValueText, metricsAt, money } from "./portfolio";
import type { Asset, PortfolioData, Transaction } from "./types";

const base = { color: "#000", createdAt: "2026-01-01" };
const tether: Asset = { id: "asset-tether", name: "تتر", category: "تتر", unit: "USDT", currentPrice: 100_000, ...base };
const btc: Asset = { id: "asset-btc", name: "بیت‌کوین", category: "کریپتو", unit: "BTC", baseAssetId: tether.id, currentPrice: 60_000, ...base };

function emptyData(assets: Asset[], transactions: Transaction[]): PortfolioData {
  return {
    assets, transactions, prices: [], attachments: [], stockOrders: [], stockDividends: [],
    stockPrices: [], settings: {}, fixedIncomeSymbols: [],
  } as unknown as PortfolioData;
}

// Tether bought with toman, then 0.01 BTC bought from tether at 50,000 USDT per BTC.
function buildScenario() {
  const usdBuy: Transaction = {
    id: "tx-usd", assetId: tether.id, type: "buy", quantity: 1000, unitPrice: 100_000, totalPrice: 100_000_000,
    date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T10:00:00Z",
  };
  const coinBuy: Transaction = {
    id: "tx-btc", assetId: btc.id, type: "buy", quantity: 0.01, unitPrice: 5_000_000_000, totalPrice: 50_000_000,
    baseUnitPrice: 50_000, sourceAssetId: tether.id, kind: "trade", purchaseCapitalType: "new_capital",
    date: "2026-01-15", attachmentIds: [], createdAt: "2026-01-15T10:00:00Z",
  };
  // Same path the transaction form uses: upsert creates the tether leg of the trade.
  return upsertTransaction(emptyData([tether, btc], [usdBuy]), coinBuy, []);
}

test("a coin trade from tether debits tether in USDT, not in toman", () => {
  const data = buildScenario();
  const leg = data.transactions.find((tx) => tx.assetId === tether.id && tx.type === "sell");
  assert.ok(leg, "tether leg exists");
  assert.equal(leg.quantity, 500, "500 USDT leaves the tether account");
  assert.equal(leg.totalPrice, 50_000_000, "toman value of the leg matches the coin trade");
  assert.equal(leg.unitPrice, 100_000, "unit price is toman per USDT");
  assert.equal(leg.kind, "transfer");
});

test("crypto metrics: growth in the base unit and in toman are reported separately", () => {
  const data = buildScenario();
  // Tether's toman price rises from 100k to 120k; BTC stays at 60k USDT.
  const assets = [{ ...tether, currentPrice: 120_000 }, btc];
  const metrics = metricsAt(assets, data.transactions, [], "2026-02-01");
  const coinMetric = metrics.find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.quantity, 0.01);
  assert.equal(coinMetric.marketValue, 72_000_000, "0.01 BTC × 60,000 USDT × 120,000 toman");
  assert.equal(coinMetric.baseValue, 600, "worth 600 USDT");
  assert.equal(coinMetric.baseProfit, 100, "base-unit profit: 600 − 500 USDT paid");
  assert.equal(coinMetric.baseProfitPercent, 20, "base-unit growth is 20%");
  assert.equal(coinMetric.totalProfit, 22_000_000, "toman profit includes the tether rate effect");
  assert.equal(Math.round(coinMetric.profitPercent), 44, "toman growth is 44%");

  const usdMetric = metrics.find((m) => m.asset.id === tether.id)!;
  assert.equal(usdMetric.quantity, 500, "500 USDT left");
  assert.equal(usdMetric.marketValue, 60_000_000);
  assert.equal(usdMetric.baseValue, undefined, "tether is not a coin");
});

test("historical valuation converts with the base price of that day", () => {
  const data = buildScenario();
  const coinMetric = metricsAt([tether, btc], data.transactions, [], "2026-01-20", undefined, false)
    .find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.marketValue, 50_000_000, "on the purchase rate the value equals the cost");
  assert.equal(coinMetric.baseProfit, 0);
});

test("a coin trade without a base price cannot show base growth", () => {
  const legacy: Transaction = {
    id: "tx-legacy", assetId: btc.id, type: "buy", quantity: 0.01, unitPrice: 5_000_000_000, totalPrice: 50_000_000,
    date: "2026-01-15", attachmentIds: [], createdAt: "2026-01-15T10:00:00Z",
  };
  const coinMetric = metricsAt([tether, btc], [legacy], [], "2026-02-01").find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.baseProfit, undefined);
  assert.equal(coinMetric.baseProfitPercent, undefined);
});

test("audit accepts a coin trade whose tether leg is an internal transfer", () => {
  const data = buildScenario();
  const report = analyzeCapital(data, 0, 0, "2026-02-01");
  const pairIssues = report.issues.filter((issue) => issue.id.startsWith("pair-") || issue.id.startsWith("transfer-") || issue.id.startsWith("link-"));
  assert.deepEqual(pairIssues.map((issue) => issue.id), [], "no missing-counterpart or link errors");
});

test("only currency units can be base units: tether category or an explicit flag, never a coin or a plain holding", () => {
  const bnb: Asset = { id: "asset-bnb", name: "BNB", category: "ارز و تتر", currentPrice: 20_000_000, isCurrencyUnit: true, ...base };
  const gold: Asset = { id: "asset-gold", name: "طلا آب شده", category: "طلا آبشده", currentPrice: 1, ...base };
  assert.equal(isCurrencyUnitAsset(tether), true, "tether category counts as a unit");
  assert.equal(isCurrencyUnitAsset(bnb), true, "flagged BNB is a unit");
  assert.equal(isCurrencyUnitAsset(gold), false, "gold is not a unit");
  assert.equal(isCurrencyUnitAsset(btc), false, "a coin is not a unit");
});

test("prices are labelled in the unit they are typed in", () => {
  assert.ok(formatUnitPrice(60_000, "تتر").endsWith(" تتر"), "coin price shows its base unit");
  assert.ok(formatUnitPrice(60_000).includes("تومان"), "without a base the price is toman");
});

test("a coin exposes its base-unit price for the bulk price editor", () => {
  const data = buildScenario();
  const coinMetric = metricsAt([{ ...tether, currentPrice: 120_000 }, btc], data.transactions, [], "2026-02-01")
    .find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.basePrice, 60_000, "the coin's base-unit price (USDT), not the toman value");
});

test("a coin reports its average cost and break-even price in the base unit", () => {
  const data = buildScenario();
  const assets = [{ ...tether, currentPrice: 120_000 }, btc];
  const coinMetric = metricsAt(assets, data.transactions, [], "2026-02-01").find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.baseAverageCost, 50_000, "0.01 BTC cost 500 USDT, so 50,000 USDT per BTC");
  assert.equal(coinMetric.basePrice, 60_000, "day price in USDT");
});

test("holdings keep the exact decimals that were entered", () => {
  assert.equal(exactQuantityText(0.123456), "۰٫۱۲۳۴۵۶", "six decimals are kept, not rounded to two");
  assert.equal(exactQuantityText(1.5), "۱٫۵");
  assert.equal(exactQuantityText(0.00000001), "۰٫۰۰۰۰۰۰۰۱", "satoshi-sized amounts are kept");
  assert.equal(exactQuantityText(1000), "۱٬۰۰۰");
});

test("percent growth is reported both in the base unit and in toman", () => {
  const data = buildScenario();
  const assets = [{ ...tether, currentPrice: 120_000 }, btc];
  const coinMetric = metricsAt(assets, data.transactions, [], "2026-02-01").find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.baseProfitPercent, 20, "tether growth 20%");
  assert.equal(Math.round(coinMetric.profitPercent), 44, "toman growth 44%");
});

test("a coin's market value is shown in its base unit and in toman", () => {
  const data = buildScenario();
  const assets = [{ ...tether, currentPrice: 120_000 }, btc];
  const metrics = metricsAt(assets, data.transactions, [], "2026-02-01");
  const coinMetric = metrics.find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.currencyValue, 600, "0.01 BTC × 60,000 USDT");
  assert.equal(coinMetric.currencyUnit, tether.name, "named after the base unit");
  assert.match(marketValueText(coinMetric), /^۶۰۰ تتر \(.+ تومان\)$/);
});

test("a tether holding's market value is also shown in tether", () => {
  const data = buildScenario();
  const assets = [{ ...tether, currentPrice: 120_000 }, btc];
  const usdMetric = metricsAt(assets, data.transactions, [], "2026-02-01").find((m) => m.asset.id === tether.id)!;
  assert.equal(usdMetric.currencyValue, 500, "500 USDT held");
  assert.equal(usdMetric.currencyUnit, tether.name);
  assert.match(marketValueText(usdMetric), /^۵۰۰ تتر \(.+ تومان\)$/);
});

test("a toman-priced asset keeps the toman-only value", () => {
  const gold: Asset = { id: "asset-gold", name: "طلا", category: "طلا", unit: "گرم", currentPrice: 26_000_000, ...base };
  const buy: Transaction = {
    id: "tx-gold", assetId: gold.id, type: "buy", quantity: 2, unitPrice: 25_000_000, totalPrice: 50_000_000,
    date: "2026-01-15", attachmentIds: [], createdAt: "2026-01-15T10:00:00Z",
  };
  const goldMetric = metricsAt([gold], [buy], [], "2026-02-01")[0];
  assert.equal(goldMetric.currencyValue, undefined);
  assert.equal(marketValueText(goldMetric), money(52_000_000));
});

test("a coin bought from tether is valued at the average cost of the tether balance, not the day's price", () => {
  const extraTether: Transaction = {
    id: "tx-usd-2", assetId: tether.id, type: "buy", quantity: 1000, unitPrice: 120_000, totalPrice: 120_000_000,
    date: "2026-01-12", attachmentIds: [], createdAt: "2026-01-12T10:00:00Z",
  };
  // 1000 USDT at 100,000 and 1000 USDT at 120,000 give an average of 110,000 toman per USDT.
  const rate = baseUnitAverageTomanRate([tether, btc], [...buildScenario().transactions, extraTether], [], tether.id, "2026-01-15");
  assert.equal(rate, 110_000);
  // Before any tether was held, there is no average to use.
  assert.equal(baseUnitAverageTomanRate([tether, btc], buildScenario().transactions, [], tether.id, "2026-01-01"), 0);
});

test("a coin fee on a buy reduces the coins kept and raises the price per kept coin", () => {
  // 0.02903563 BTC bought at 60,000 USDT each, paying a 0.1% fee in BTC.
  const gross = 0.02903563;
  const fee = 0.00002903563;
  const recorded = gross - fee;
  const effectiveBase = 60_000 * gross / recorded;
  const usdBuy: Transaction = {
    id: "tx-usd-coin-fee", assetId: tether.id, type: "buy", quantity: 5000, unitPrice: 100_000, totalPrice: 500_000_000,
    date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T10:00:00Z",
  };
  const buy: Transaction = {
    id: "tx-fee-coin", assetId: btc.id, type: "buy", quantity: recorded, unitPrice: effectiveBase * 100_000,
    totalPrice: gross * 60_000 * 100_000, baseUnitPrice: effectiveBase, sourceAssetId: tether.id, kind: "trade",
    fee: { amount: fee, unit: "asset", grossQuantity: gross, grossBaseUnitPrice: 60_000 },
    purchaseCapitalType: "new_capital", date: "2026-01-15", attachmentIds: [], createdAt: "2026-01-15T10:00:00Z",
  };
  const data = upsertTransaction(emptyData([tether, btc], [usdBuy]), buy, []);
  const leg = data.transactions.find((tx) => tx.assetId === tether.id && tx.type === "sell" && tx.linkedTransactionId === buy.id)!;
  assert.ok(Math.abs(leg.quantity - gross * 60_000) < 1e-6, "tether leaves for the whole purchase: 1,742.14 USDT");
  const coinMetric = metricsAt([tether, btc], data.transactions, [], "2026-02-01").find((m) => m.asset.id === btc.id)!;
  assert.ok(Math.abs(coinMetric.quantity - recorded) < 1e-12, "the coins kept are gross minus the fee");
  assert.ok(Math.abs((coinMetric.baseAverageCost ?? 0) - 60_060.06) < 0.01, "price per kept coin: 60,060.06 USDT");
  assert.ok(Math.abs(coinMetric.averageCost - effectiveBase * 100_000) < 1, "toman price per kept coin matches");
});

test("a coin fee on a sell is taken from the proceeds that reach the base account", () => {
  const usdBuy: Transaction = {
    id: "tx-usd-sell-fee", assetId: tether.id, type: "buy", quantity: 10_000, unitPrice: 100_000, totalPrice: 1_000_000_000,
    date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T10:00:00Z",
  };
  const coinBuy: Transaction = {
    id: "tx-btc-sell-base", assetId: btc.id, type: "buy", quantity: 0.05, unitPrice: 60_000 * 100_000, totalPrice: 0.05 * 60_000 * 100_000,
    baseUnitPrice: 60_000, sourceAssetId: tether.id, kind: "trade", purchaseCapitalType: "new_capital",
    date: "2026-01-12", attachmentIds: [], createdAt: "2026-01-12T10:00:00Z",
  };
  const base = upsertTransaction(emptyData([tether, btc], [usdBuy]), coinBuy, []);
  // Sell 0.01 BTC at 60,000 USDT; 0.00001 BTC of it is the fee, so the buyer receives 0.00999 BTC worth.
  const gross = 0.01;
  const fee = 0.00001;
  const effectiveBase = 60_000 * (gross - fee) / gross;
  const sell: Transaction = {
    id: "tx-btc-sell", assetId: btc.id, type: "sell", quantity: gross, unitPrice: effectiveBase * 100_000,
    totalPrice: gross * effectiveBase * 100_000, baseUnitPrice: effectiveBase, destinationAssetId: tether.id, kind: "trade",
    fee: { amount: fee, unit: "asset", grossQuantity: gross, grossBaseUnitPrice: 60_000 },
    date: "2026-01-20", attachmentIds: [], createdAt: "2026-01-20T10:00:00Z",
  };
  const data = upsertTransaction(base, sell, []);
  const leg = data.transactions.find((tx) => tx.assetId === tether.id && tx.type === "buy" && tx.linkedTransactionId === sell.id)!;
  assert.ok(Math.abs(leg.quantity - 599.4) < 1e-6, "599.4 USDT arrives: 0.00999 BTC at 60,000");
  const coinMetric = metricsAt([tether, btc], data.transactions, [], "2026-02-01").find((m) => m.asset.id === btc.id)!;
  assert.ok(Math.abs(coinMetric.quantity - 0.04) < 1e-12, "0.01 BTC left the account");
});

test("a base-unit fee on a sell reduces what arrives in the base account", () => {
  const usdBuy: Transaction = {
    id: "tx-usd-sell-base-fee", assetId: tether.id, type: "buy", quantity: 10_000, unitPrice: 100_000, totalPrice: 1_000_000_000,
    date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T10:00:00Z",
  };
  const coinBuy: Transaction = {
    id: "tx-btc-base-sell", assetId: btc.id, type: "buy", quantity: 0.05, unitPrice: 60_000 * 100_000, totalPrice: 0.05 * 60_000 * 100_000,
    baseUnitPrice: 60_000, sourceAssetId: tether.id, kind: "trade", purchaseCapitalType: "new_capital",
    date: "2026-01-12", attachmentIds: [], createdAt: "2026-01-12T10:00:00Z",
  };
  const base = upsertTransaction(emptyData([tether, btc], [usdBuy]), coinBuy, []);
  // Sell 0.01 BTC at 60,000 USDT with a 5 USDT fee taken from the proceeds.
  const sell: Transaction = {
    id: "tx-btc-base-fee-sell", assetId: btc.id, type: "sell", quantity: 0.01, unitPrice: 60_000 * 100_000,
    totalPrice: (0.01 * 60_000 - 5) * 100_000, baseUnitPrice: 60_000, destinationAssetId: tether.id, kind: "trade",
    fee: { amount: 5, unit: "base" },
    date: "2026-01-20", attachmentIds: [], createdAt: "2026-01-20T10:00:00Z",
  };
  const data = upsertTransaction(base, sell, []);
  const leg = data.transactions.find((tx) => tx.assetId === tether.id && tx.type === "buy" && tx.linkedTransactionId === sell.id)!;
  assert.equal(leg.quantity, 595, "595 USDT arrives: 600 minus the 5 USDT fee");
});

test("a base-unit fee is paid from the tether account and included in the coin's cost", () => {
  const usdBuy: Transaction = {
    id: "tx-usd-fee", assetId: tether.id, type: "buy", quantity: 1000, unitPrice: 100_000, totalPrice: 100_000_000,
    date: "2026-01-10", attachmentIds: [], createdAt: "2026-01-10T10:00:00Z",
  };
  // 0.01 BTC at 50,000 USDT plus a 5 USDT fee paid in tether.
  const buy: Transaction = {
    id: "tx-fee-base", assetId: btc.id, type: "buy", quantity: 0.01, unitPrice: 50_000 * 100_000,
    totalPrice: (0.01 * 50_000 + 5) * 100_000, baseUnitPrice: 50_000, sourceAssetId: tether.id, kind: "trade",
    fee: { amount: 5, unit: "base" }, purchaseCapitalType: "new_capital",
    date: "2026-01-16", attachmentIds: [], createdAt: "2026-01-16T10:00:00Z",
  };
  const data = upsertTransaction(emptyData([tether, btc], [usdBuy]), buy, []);
  const leg = data.transactions.find((tx) => tx.assetId === tether.id && tx.type === "sell" && tx.linkedTransactionId === buy.id);
  assert.ok(leg, "the tether leg exists");
  assert.equal(leg.quantity, 505, "tether leaves the account: 500 for the coins and 5 for the fee");
  assert.equal(leg.unitPrice, 100_000);
  const metrics = metricsAt([tether, btc], data.transactions, [], "2026-02-01");
  assert.equal(metrics.find((m) => m.asset.id === tether.id)!.quantity, 495, "tether balance: 1000 − 505");
  const coinMetric = metrics.find((m) => m.asset.id === btc.id)!;
  assert.equal(coinMetric.quantity, 0.01, "the coins are not reduced by a base-unit fee");
  assert.equal(coinMetric.baseAverageCost, 50_500, "per coin: 505 USDT ÷ 0.01 BTC");
});
