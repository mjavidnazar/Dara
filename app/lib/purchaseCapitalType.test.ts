import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StockOrderModal, TransactionModal } from "../components/Modals";
import { sanitizePortfolioData } from "./db";
import { emptyData, metricsAt } from "./portfolio";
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
  type: "buy" | "sell",
  quantity: number,
  totalPrice: number,
  date: string,
  purchaseCapitalType?: Transaction["purchaseCapitalType"],
): Transaction {
  return {
    id,
    assetId: asset.id,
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
  purchaseCapitalType?: StockOrder["purchaseCapitalType"],
): StockOrder {
  return {
    id,
    symbol: "نماد",
    type: "buy",
    quantity: 1,
    unitPrice: 10,
    totalPrice: 10,
    date: "2026-01-01",
    ...(purchaseCapitalType ? { purchaseCapitalType } : {}),
  };
}

test("reinvestment remains in holdings and cost basis but does not increase the return denominator", () => {
  const transactions = [
    transaction("outside", "buy", 10, 100, "2026-01-01", "new_capital"),
    transaction("reinvestment", "buy", 5, 50, "2026-01-02", "reinvestment"),
    transaction("sale", "sell", 5, 60, "2026-01-03"),
  ];
  const [metric] = metricsAt([asset], transactions, [], "2026-01-03");

  assert.equal(metric.totalGrossBuys, 150);
  assert.equal(metric.returnCapitalBase, 100);
  assert.equal(metric.quantity, 10);
  assert.equal(metric.costBasis, 100);
  assert.equal(metric.realizedProfit, 10);
  assert.equal(metric.unrealizedProfit, 20);
  assert.equal(metric.totalProfit, 30);
  assert.equal(metric.profitPercent, 30);
});

test("old purchases without a source label remain part of the return denominator", () => {
  const [metric] = metricsAt(
    [{ ...asset, currentPrice: 24 }],
    [transaction("legacy", "buy", 2, 40, "2026-01-01")],
    [],
    "2026-01-01",
  );
  assert.equal(metric.returnCapitalBase, 40);
  assert.equal(metric.profitPercent, 20); // 8 current profit / 40 old purchase cost
});

test("backup cleanup preserves purchase source on asset transactions and stock orders", () => {
  const restored = sanitizePortfolioData({
    ...emptyData(),
    assets: [asset],
    transactions: [
      transaction("new", "buy", 1, 10, "2026-01-01", "new_capital"),
      transaction("reinvestment", "buy", 1, 10, "2026-01-02", "reinvestment"),
      transaction("legacy", "buy", 1, 10, "2026-01-03"),
    ],
    stockOrders: [
      stockOrder("stock-new", "new_capital"),
      stockOrder("stock-reinvestment", "reinvestment"),
      stockOrder("stock-legacy"),
    ],
  })!;

  assert.equal(restored.transactions[0].purchaseCapitalType, "new_capital");
  assert.equal(restored.transactions[1].purchaseCapitalType, "reinvestment");
  assert.equal(restored.transactions[2].purchaseCapitalType, undefined);
  assert.equal(restored.stockOrders[0].purchaseCapitalType, "new_capital");
  assert.equal(restored.stockOrders[1].purchaseCapitalType, "reinvestment");
  assert.equal(restored.stockOrders[2].purchaseCapitalType, undefined);
});

test("new purchase forms default to fresh capital and legacy unmarked edits stay unclassified", () => {
  const data = { ...emptyData(), assets: [asset, cashAsset] };
  const sourceSelect = (markup: string, id: string) => {
    const select = markup.match(new RegExp(`<select[^>]*id="${id}"[\\s\\S]*?<\\/select>`))?.[0];
    assert.ok(select, `missing source selector: ${id}`);
    return select;
  };

  const newAsset = sourceSelect(renderToStaticMarkup(createElement(TransactionModal, {
    data,
    editing: null,
    onClose: () => {},
    onSave: () => {},
  })), "transaction-purchase-capital-type");
  const oldAsset = sourceSelect(renderToStaticMarkup(createElement(TransactionModal, {
    data,
    editing: transaction("old-asset", "buy", 1, 10, "2026-01-01"),
    onClose: () => {},
    onSave: () => {},
  })), "transaction-purchase-capital-type");
  const newStock = sourceSelect(renderToStaticMarkup(createElement(StockOrderModal, {
    cashAccounts: [cashAsset],
    onClose: () => {},
    onSave: () => {},
  })), "stock-purchase-capital-type");
  const oldStock = sourceSelect(renderToStaticMarkup(createElement(StockOrderModal, {
    order: stockOrder("old-stock"),
    cashAccounts: [cashAsset],
    onClose: () => {},
    onSave: () => {},
  })), "stock-purchase-capital-type");

  for (const select of [newAsset, newStock]) {
    assert.match(select, /<option value="new_capital" selected="">/);
    assert.match(select, /required=""/);
  }
  for (const select of [oldAsset, oldStock]) {
    assert.match(select, /<option value="" selected="">/);
    assert.doesNotMatch(select, /required=""/);
    assert.match(select, /بدون برچسب/);
  }
});
