import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DashboardView } from "../components/Views";
import { analyzeCapital } from "./capitalReport";
import { buildPurchaseFundingAllocation, calculateBourseSummary, emptyData, money, metricsAt, stockMetrics } from "./portfolio";
import type { Asset, PortfolioData, PriceHistory, Transaction } from "./types";

const coin: Asset = {
  id: "asset-coin", name: "سکه", category: "طلا" as Asset["category"], unit: "عدد",
  currentPrice: 150, color: "#d97706", createdAt: "2026-01-01T00:00:00.000Z",
};
const txs: Transaction[] = [
  { id: "old-buy", assetId: coin.id, type: "buy", quantity: 1, unitPrice: 123457, totalPrice: 123457, date: "2026-01-02", notes: "خریدِ قدیمی", attachmentIds: [], createdAt: "2026-01-02T00:00:00.000Z" },
  { id: "new-buy", assetId: coin.id, type: "buy", quantity: 1, unitPrice: 222223, totalPrice: 222223, date: "2026-02-10", notes: "خریدِ بازه", attachmentIds: [], createdAt: "2026-02-10T00:00:00.000Z" },
];

function render(dateFrom: string) {
  const prices: PriceHistory[] = [
    { id: "p-open", assetId: coin.id, price: 150001, date: "2026-01-31" },
    { id: "p-close", assetId: coin.id, price: 200003, date: "2026-02-28" },
  ];
  const data: PortfolioData = { ...emptyData(), assets: [coin], transactions: txs, prices };
  const funding = buildPurchaseFundingAllocation(data.assets, data.transactions, [], "2026-02-28").byPurchase;
  const metrics = metricsAt(data.assets, data.transactions, data.prices, "2026-02-28", funding, false);
  const stockSummary = calculateBourseSummary(stockMetrics([], [], [], undefined, "2026-02-28"), [], [], [], [], undefined, "2026-02-28");
  const totalValue = metrics.reduce((sum, m) => sum + m.marketValue, 0);
  const totalProfit = metrics.reduce((sum, m) => sum + m.totalProfit, 0);
  return renderToStaticMarkup(createElement(DashboardView, {
    data, metrics, timeline: [], totalValue, totalProfit, totalProfitPercent: 12.5,
    dateFrom, dateTo: "2026-02-28", segments: [], stockSummary,
    cashAvailable: { hami: 0, kian: 0 }, onSetKianBalance: () => {}, onShowTransactions: () => {},
    onNavigateToStocks: () => {}, capitalReport: analyzeCapital(data, totalValue, totalProfit, "2026-02-28"),
    onShowCapitalReport: () => {}, onImportBackup: () => {},
  }));
}

test("dashboard labels switch to the selected-period wording when a range is set", () => {
  const period = render("2026-02-01");
  assert.match(period, /<span class="card-label">سود و زیان بازهٔ انتخابی<\/span>/);
  assert.match(period, /ساده و غیرسالانه/);
  assert.doesNotMatch(period, /<span class="card-label">مجموع سود و زیان کل<\/span>/);
  const lifetime = render("");
  assert.match(lifetime, /<span class="card-label">مجموع سود و زیان کل<\/span>/);
  assert.doesNotMatch(lifetime, /سود و زیان بازهٔ انتخابی/);
});

test("recent activity on the dashboard is limited to the selected range", () => {
  const period = render("2026-02-01");
  assert.match(period, new RegExp(money(222223).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "in-range activity is shown");
  assert.doesNotMatch(period, new RegExp(money(123457).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "pre-range activity is not shown");
  assert.match(render(""), new RegExp(money(123457).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
