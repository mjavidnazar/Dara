import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StockOrderModal, TransactionModal } from "../components/Modals";
import { sanitizePortfolioData } from "./db";
import {
  buildPurchaseFundingAllocation,
  calculateBourseSummary,
  emptyData,
  metricsAt,
  stockMetrics,
} from "./portfolio";
import type { Asset, StockOrder, Transaction } from "./types";

const asset: Asset = {
  id: "gold",
  name: "طلا",
  category: "طلا آبشده",
  unit: "گرم",
  currentPrice: 12,
  color: "#c90",
  createdAt: "2026-01-01",
};
const secondAsset: Asset = {
  ...asset,
  id: "tether",
  name: "تتر",
  category: "تتر",
};
const cashAsset: Asset = {
  id: "bank",
  name: "بانک",
  category: "نقد",
  unit: "تومان",
  currentPrice: 1,
  color: "#177",
  createdAt: "2026-01-01",
};

function transaction(
  id: string,
  assetId: string,
  type: "buy" | "sell",
  quantity: number,
  totalPrice: number,
  date: string,
  purchaseCapitalType?: Transaction["purchaseCapitalType"],
): Transaction {
  return {
    id,
    assetId,
    type,
    quantity,
    unitPrice: totalPrice / quantity,
    totalPrice,
    date,
    createdAt: `${date}T12:00:00Z`,
    attachmentIds: [],
    ...(purchaseCapitalType ? { purchaseCapitalType } : {}),
  };
}

function stockOrder(
  id: string,
  type: "buy" | "sell",
  quantity: number,
  totalPrice: number,
  date: string,
  purchaseCapitalType?: StockOrder["purchaseCapitalType"],
  symbol = "نماد",
): StockOrder {
  return {
    id,
    symbol,
    type,
    quantity,
    unitPrice: totalPrice / quantity,
    totalPrice,
    date,
    ...(purchaseCapitalType ? { purchaseCapitalType } : {}),
  };
}

test("reinvestment uses whole sale proceeds, including returned principal, and records only the uncovered amount as fresh", () => {
  const transactions = [
    transaction("outside", asset.id, "buy", 1, 100, "2026-01-01", "new_capital"),
    transaction("sale", asset.id, "sell", 1, 120, "2026-01-02"),
    transaction("reinvestment", asset.id, "buy", 1, 150, "2026-01-03", "reinvestment"),
  ];
  const allocation = buildPurchaseFundingAllocation([asset], transactions, [], "2026-01-03");
  const breakdown = allocation.byPurchase.get(transactions[2]);
  const [metric] = metricsAt([asset], transactions, [], "2026-01-03", allocation.byPurchase);

  assert.deepEqual(breakdown, { reinvestedSaleProceeds: 120, outsideCapital: 30 });
  assert.equal(metric.totalGrossBuys, 250);
  assert.equal(metric.totalGrossSells, 120);
  assert.equal(metric.returnCapitalBase, 130, "100 fresh initially + 30 uncovered on the reinvestment buy");
  assert.equal(metric.quantity, 1);
  assert.equal(metric.costBasis, 150, "the full reinvestment purchase remains in holdings and cost basis");
  assert.equal(allocation.unusedSaleProceeds, 0);
});

test("the recorded-sales example is allocated automatically without a manual split", () => {
  const transactions = [
    transaction("first-buy", asset.id, "buy", 809, 499_743_570, "2026-01-01", "new_capital"),
    transaction("sale-112", asset.id, "sell", 112, 80_213_056, "2026-01-02"),
    transaction("sale-86", asset.id, "sell", 86, 71_110_132, "2026-01-03"),
    transaction("reinvestment-buy", asset.id, "buy", 395, 296_958_630, "2026-01-04", "reinvestment"),
  ];
  const allocation = buildPurchaseFundingAllocation([asset], transactions, [], "2026-01-04");
  const [metric] = metricsAt([asset], transactions, [], "2026-01-04", allocation.byPurchase);

  assert.deepEqual(allocation.byPurchase.get(transactions[3]), {
    reinvestedSaleProceeds: 151_323_188,
    outsideCapital: 145_635_442,
  });
  assert.equal(metric.totalGrossBuys, 796_702_200);
  assert.equal(metric.totalGrossSells, 151_323_188);
  assert.equal(metric.returnCapitalBase, 645_379_012);
  assert.equal(metric.realizedProfit, 29_012_648);
  assert.equal(metric.quantity, 1_006);
  assert.equal(metric.costBasis, 674_391_660, "all 296,958,630 of the later purchase remains in cost basis");
});

test("one portfolio-wide sale pool funds asset and stock reinvestments once, proportionally", () => {
  const transactions = [
    transaction("first-buy", asset.id, "buy", 1, 80, "2026-01-01", "new_capital"),
    transaction("sale", asset.id, "sell", 1, 100, "2026-01-02"),
    transaction("asset-reinvestment", asset.id, "buy", 1, 50, "2026-01-03", "reinvestment"),
  ];
  const orders = [stockOrder("stock-reinvestment", "buy", 2, 100, "2026-01-03", "reinvestment")];
  const allocation = buildPurchaseFundingAllocation([asset, secondAsset], transactions, orders, "2026-01-03");
  const assetFunding = allocation.byPurchase.get(transactions[2])!;
  const stockFunding = allocation.byPurchase.get(orders[0])!;
  const [assetMetric] = metricsAt([asset], transactions, [], "2026-01-03", allocation.byPurchase);
  const [stockMetric] = stockMetrics(orders, [], [], allocation.byPurchase);
  const summary = calculateBourseSummary([stockMetric], orders, [asset, secondAsset], transactions, [], allocation.byPurchase);

  assert.ok(Math.abs(assetFunding.reinvestedSaleProceeds - 100 / 3) < 1e-9);
  assert.ok(Math.abs(stockFunding.reinvestedSaleProceeds - 200 / 3) < 1e-9);
  assert.ok(Math.abs(assetFunding.reinvestedSaleProceeds + stockFunding.reinvestedSaleProceeds - 100) < 1e-9,
    "the full 100 sale proceeds (80 principal + 20 realized gain) are consumed once");
  assert.ok(Math.abs(assetMetric.returnCapitalBase - (80 + 50 - 100 / 3)) < 1e-9);
  assert.ok(Math.abs(stockMetric.returnCapitalBase - (100 - 200 / 3)) < 1e-9);
  assert.ok(Math.abs(summary.returnCapitalBase - stockMetric.returnCapitalBase) < 1e-9);
  assert.equal(allocation.unusedSaleProceeds, 0);
});

test("same-day sales cannot fund same-day buys; proceeds carry forward and never fund purchases twice", () => {
  const sale = transaction("sale", asset.id, "sell", 1, 100, "2026-01-02");
  const sameDayBuy = transaction("same-day-buy", asset.id, "buy", 1, 50, "2026-01-02", "reinvestment");
  const nextDayBuy = transaction("next-day-buy", asset.id, "buy", 1, 80, "2026-01-03", "reinvestment");
  const laterBuy = transaction("later-buy", asset.id, "buy", 1, 50, "2026-01-04", "reinvestment");
  const allocation = buildPurchaseFundingAllocation(
    [asset], [sale, sameDayBuy, nextDayBuy, laterBuy], [], "2026-01-04",
  );

  assert.deepEqual(allocation.byPurchase.get(sameDayBuy), { reinvestedSaleProceeds: 0, outsideCapital: 50 });
  assert.deepEqual(allocation.byPurchase.get(nextDayBuy), { reinvestedSaleProceeds: 80, outsideCapital: 0 });
  assert.deepEqual(allocation.byPurchase.get(laterBuy), { reinvestedSaleProceeds: 20, outsideCapital: 30 });
  assert.equal(allocation.unusedSaleProceeds, 0);
  assert.equal([sameDayBuy, nextDayBuy, laterBuy].reduce(
    (sum, buy) => sum + allocation.byPurchase.get(buy)!.reinvestedSaleProceeds, 0,
  ), 100, "the single sale receipt is allocated only once");
});

test("cash withdrawals and external-capital movements do not masquerade as sale proceeds", () => {
  const cashWithdrawal = transaction("cash-withdrawal", cashAsset.id, "sell", 1, 100, "2026-01-01");
  const capitalOut = {
    ...transaction("capital-out", asset.id, "sell", 1, 100, "2026-01-01"),
    kind: "capital_out" as const,
  };
  const reinvestment = transaction("reinvestment", asset.id, "buy", 1, 100, "2026-01-02", "reinvestment");
  const allocation = buildPurchaseFundingAllocation(
    [asset, cashAsset], [cashWithdrawal, capitalOut, reinvestment], [], "2026-01-02",
  );
  assert.deepEqual(allocation.byPurchase.get(reinvestment), { reinvestedSaleProceeds: 0, outsideCapital: 100 });
});

test("unmarked legacy purchases still count fully as outside capital", () => {
  const legacy = transaction("legacy", asset.id, "buy", 2, 40, "2026-01-01");
  const [metric] = metricsAt([asset], [legacy], [], "2026-01-01");
  assert.equal(metric.returnCapitalBase, 40);
});

test("backup cleanup remains compatible and normalizes the old mixed marker", () => {
  const oldMixedTransaction = {
    ...transaction("mixed", asset.id, "buy", 1, 10, "2026-01-03"),
    purchaseCapitalType: "mixed",
    purchaseOutsideCapitalAmount: 4,
  };
  const oldMixedOrder = {
    ...stockOrder("stock-mixed", "buy", 1, 10, "2026-01-03"),
    purchaseCapitalType: "mixed",
    purchaseOutsideCapitalAmount: 4,
  };
  const restored = sanitizePortfolioData({
    ...emptyData(),
    assets: [asset],
    transactions: [
      transaction("new", asset.id, "buy", 1, 10, "2026-01-01", "new_capital"),
      transaction("reinvestment", asset.id, "buy", 1, 10, "2026-01-02", "reinvestment"),
      oldMixedTransaction,
      transaction("legacy", asset.id, "buy", 1, 10, "2026-01-04"),
    ],
    stockOrders: [
      stockOrder("stock-new", "buy", 1, 10, "2026-01-01", "new_capital"),
      stockOrder("stock-reinvestment", "buy", 1, 10, "2026-01-02", "reinvestment"),
      oldMixedOrder,
      stockOrder("stock-legacy", "buy", 1, 10, "2026-01-04"),
    ],
  })!;

  assert.equal(restored.transactions[0].purchaseCapitalType, "new_capital");
  assert.equal(restored.transactions[1].purchaseCapitalType, "reinvestment");
  assert.equal(restored.transactions[2].purchaseCapitalType, "reinvestment");
  assert.equal("purchaseOutsideCapitalAmount" in restored.transactions[2], false);
  assert.equal(restored.transactions[3].purchaseCapitalType, undefined);
  assert.equal(restored.stockOrders[0].purchaseCapitalType, "new_capital");
  assert.equal(restored.stockOrders[1].purchaseCapitalType, "reinvestment");
  assert.equal(restored.stockOrders[2].purchaseCapitalType, "reinvestment");
  assert.equal("purchaseOutsideCapitalAmount" in restored.stockOrders[2], false);
  assert.equal(restored.stockOrders[3].purchaseCapitalType, undefined);
});

test("purchase forms keep legacy rows unclassified and offer only automatic reinvestment", () => {
  const data = { ...emptyData(), assets: [asset, cashAsset] };
  const sourceSelect = (markup: string, id: string) => {
    const select = markup.match(new RegExp(`<select[^>]*id="${id}"[\\s\\S]*?<\\/select>`))?.[0];
    assert.ok(select, `missing source selector: ${id}`);
    return select;
  };

  const newAssetMarkup = renderToStaticMarkup(createElement(TransactionModal, {
    data,
    editing: null,
    onClose: () => {},
    onSave: () => {},
  }));
  const oldAssetMarkup = renderToStaticMarkup(createElement(TransactionModal, {
    data,
    editing: transaction("old-asset", asset.id, "buy", 1, 10, "2026-01-01"),
    onClose: () => {},
    onSave: () => {},
  }));
  const newStockMarkup = renderToStaticMarkup(createElement(StockOrderModal, {
    cashAccounts: [cashAsset],
    onClose: () => {},
    onSave: () => {},
  }));
  const oldStockMarkup = renderToStaticMarkup(createElement(StockOrderModal, {
    order: stockOrder("old-stock", "buy", 1, 10, "2026-01-01"),
    cashAccounts: [cashAsset],
    onClose: () => {},
    onSave: () => {},
  }));

  for (const [markup, id] of [
    [newAssetMarkup, "transaction-purchase-capital-type"],
    [newStockMarkup, "stock-purchase-capital-type"],
  ]) {
    const select = sourceSelect(markup, id);
    assert.match(select, /<option value="new_capital" selected="">/);
    assert.match(select, /<option value="reinvestment">ورود مجدد؛ محاسبهٔ خودکار عواید فروش/);
    assert.doesNotMatch(select, /mixed|ترکیبی/);
    assert.match(select, /required=""/);
    assert.match(markup, /اصل سرمایهٔ برگشتی/);
    assert.doesNotMatch(markup, /purchase-outside-capital-amount/);
  }
  for (const [markup, id] of [
    [oldAssetMarkup, "transaction-purchase-capital-type"],
    [oldStockMarkup, "stock-purchase-capital-type"],
  ]) {
    const select = sourceSelect(markup, id);
    assert.match(select, /<option value="" selected="">/);
    assert.doesNotMatch(select, /required=""/);
    assert.match(select, /بدون برچسب/);
    assert.doesNotMatch(markup, /purchase-outside-capital-amount/);
  }
});
