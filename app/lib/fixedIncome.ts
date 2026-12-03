import type {
  Asset,
  PortfolioData,
  PriceHistory,
  StockDividend,
  StockOrder,
  Transaction,
} from "./types";
import { isGeneratedStockTransfer, normalizeSymbol, safeNumber, uid } from "./portfolio";

/**
 * Bourse symbols that are fixed-income funds (e.g. داریک) are moved out of the
 * Bourse sub-portfolio into their own asset. The asset is valued at NAV
 * (units × current unit price), like other unit-based assets. The category is
 * deliberately not "صندوق درآمد ثابت": that category switches the asset to the
 * accrual model, which would ignore the unit price.
 */
export const FIXED_INCOME_ASSET_CATEGORY = "صندوق سرمایه‌گذاری";

/** Same key the Bourse importer uses to detect an already-imported row. */
export function stockOrderKey(order: Pick<StockOrder, "sourceKey" | "date" | "type" | "symbol" | "quantity" | "unitPrice" | "totalPrice">): string {
  return order.sourceKey ?? [order.date, order.type, order.symbol, order.quantity, order.unitPrice, order.totalPrice].join("|");
}

export function fixedIncomeSymbols(data: PortfolioData): string[] {
  const seen = new Set<string>();
  for (const raw of data.settings?.fixedIncomeSymbols ?? []) {
    const key = normalizeSymbol(raw);
    if (key) seen.add(key);
  }
  return Array.from(seen);
}

function findSymbolAsset(assets: Asset[], symbol: string): Asset | undefined {
  return assets.find((asset) => normalizeSymbol(asset.symbol) === symbol)
    ?? assets.find((asset) => normalizeSymbol(asset.name) === symbol);
}

/**
 * Marks a Bourse symbol as a fixed-income fund and moves its existing history.
 * Idempotent: once the symbol has no Bourse rows left, running it again changes nothing.
 */
export function markFixedIncomeSymbol(data: PortfolioData, symbol: string): { data: PortfolioData; movedCount: number } {
  const key = normalizeSymbol(symbol);
  if (!key) return { data, movedCount: 0 };
  const withSymbol: PortfolioData = {
    ...data,
    settings: {
      ...data.settings,
      fixedIncomeSymbols: Array.from(new Set([...fixedIncomeSymbols(data), key])),
    },
  };
  return migrateFixedIncomeStocks(withSymbol);
}

/** Moves every marked symbol's Bourse history into its asset. Safe to run repeatedly. */
export function migrateFixedIncomeStocks(data: PortfolioData): { data: PortfolioData; movedCount: number } {
  let next = data;
  let movedCount = 0;
  for (const symbol of fixedIncomeSymbols(data)) {
    const result = moveSymbol(next, symbol);
    next = result.data;
    movedCount += result.movedCount;
  }
  return { data: next, movedCount };
}

function moveSymbol(data: PortfolioData, symbol: string): { data: PortfolioData; movedCount: number } {
  const orders = (data.stockOrders || []).filter((o) => normalizeSymbol(o.symbol) === symbol);
  const prices = (data.stockPrices || []).filter((p) => normalizeSymbol(p.symbol) === symbol);
  const dividends = (data.stockDividends || []).filter(
    (d) => normalizeSymbol(d.symbol) === symbol && d.status === "paid" && !d.receivedOutside
  );
  if (orders.length === 0 && prices.length === 0 && dividends.length === 0) {
    return { data, movedCount: 0 };
  }

  // 1. Asset: reuse an existing one for this symbol, otherwise create it.
  const existing = findSymbolAsset(data.assets, symbol);
  const asset: Asset = existing
    ? { ...existing, symbol: existing.symbol ?? symbol }
    : {
        id: uid("asset"),
        name: symbol,
        symbol,
        category: FIXED_INCOME_ASSET_CATEGORY,
        unit: "واحد",
        currentPrice: 0,
        color: "#4f46e5",
        createdAt: new Date().toISOString(),
      };

  // 2. Orders become trades. Buy unit cost includes commission (totalPrice ÷ quantity).
  const orderTransactions: Transaction[] = orders.map((order) => {
    const quantity = safeNumber(order.quantity);
    const total = safeNumber(order.totalPrice);
    const action = order.type === "sell" ? "فروش" : "خرید";
    return {
      id: `fixed-income-${order.id}`,
      assetId: asset.id,
      type: order.type,
      quantity,
      unitPrice: quantity > 0 ? total / quantity : safeNumber(order.unitPrice),
      totalPrice: total,
      date: order.date,
      notes: `${action} ${quantity} واحد ${symbol} (منتقل از بورس) [${stockOrderKey(order)}]`,
      attachmentIds: [],
      kind: "trade",
      purchaseCapitalType: order.purchaseCapitalType,
      createdAt: order.date,
    };
  });

  // 3. Generated Hami/bank settlement rows would be deleted by syncStockCashTransfers
  //    once their order is gone. Keep them as ordinary transfers instead.
  const orderIds = new Set(orders.map((o) => o.id));
  const settlementRows: Transaction[] = [];
  const settlementIds = new Set<string>();
  for (const tx of data.transactions || []) {
    if (!isGeneratedStockTransfer(tx)) continue;
    const order = orders.find((o) => tx.notes?.includes(`[stock-order:${o.id}]`));
    if (!order) continue;
    settlementIds.add(tx.id);
    settlementRows.push({
      ...tx,
      id: `fixed-income-cash-${tx.id}`,
      notes: tx.notes?.replace(`[stock-order:${order.id}]`, `[${stockOrderKey(order)}]`),
    });
  }
  const keptTransactions = (data.transactions || []).filter((tx) => !settlementIds.has(tx.id));

  // 4. Dividends that were actually paid become interest income on the asset.
  const dividendTransactions: Transaction[] = dividends.map((d: StockDividend) => ({
    id: `fixed-income-div-${d.id}`,
    assetId: asset.id,
    type: "buy",
    quantity: safeNumber(d.amount),
    unitPrice: 1,
    totalPrice: safeNumber(d.amount),
    date: d.date,
    notes: `سود صندوق ${symbol} (منتقل از بورس)`,
    attachmentIds: [],
    kind: "interest",
    createdAt: d.date,
  }));
  const movedDividendIds = new Set(dividends.map((d) => d.id));

  // 5. Prices become asset price history; the latest one sets the NAV.
  const priceRows: PriceHistory[] = prices.map((p) => ({
    id: `fixed-income-price-${p.id}`,
    assetId: asset.id,
    price: safeNumber(p.price),
    date: p.date,
  }));
  const latest = [...priceRows].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const existingPriceIds = new Set((data.prices || []).map((p) => p.id));
  const assetWithPrice: Asset = latest ? { ...asset, currentPrice: latest.price } : asset;

  const assets = existing
    ? data.assets.map((a) => (a.id === existing.id ? assetWithPrice : a))
    : [...data.assets, assetWithPrice];

  return {
    movedCount: orders.length,
    data: {
      ...data,
      assets,
      stockOrders: (data.stockOrders || []).filter((o) => !orderIds.has(o.id)),
      stockPrices: (data.stockPrices || []).filter((p) => !prices.some((x) => x.id === p.id)),
      stockDividends: (data.stockDividends || []).filter((d) => !movedDividendIds.has(d.id)),
      transactions: [
        ...keptTransactions,
        ...orderTransactions,
        ...settlementRows,
        ...dividendTransactions,
      ],
      prices: [
        ...(data.prices || []),
        ...priceRows.filter((p) => !existingPriceIds.has(p.id)),
      ],
    },
  };
}
