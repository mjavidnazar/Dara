import {
  assetMode,
  buildPurchaseFundingAllocation,
  isCashAccount,
  metricsAt,
  normalizeSymbol,
  stockMetrics,
  todayIso,
  uid,
  validIsoDate,
  copyBalanceSnapshots,
} from "./portfolio";
import type {
  CarryOverRow,
  PortfolioData,
  PortfolioPeriod,
  StockOrder,
  StockPrice,
  Transaction,
  PriceHistory,
} from "./types";

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Kian fund shares are tracked separately from the Bourse sub-portfolio. */
function isKianSymbol(symbol: string | undefined): boolean {
  const key = normalizeSymbol(symbol);
  return key === "کیان" || key.includes("کیان");
}

export function sortedPeriods(periods: PortfolioPeriod[] = []): PortfolioPeriod[] {
  return [...periods].sort((a, b) => a.from.localeCompare(b.from));
}

export function openPeriod(periods: PortfolioPeriod[] = []): PortfolioPeriod | undefined {
  return sortedPeriods(periods).find((period) => !period.to);
}

/**
 * Holdings at the close of `closeDate`, valued at that day's snapshot. These
 * become the editable carry-over rows for the period that starts the next day.
 */
export function proposeCarryOver(data: PortfolioData, closeDate: string): CarryOverRow[] {
  const funding = buildPurchaseFundingAllocation(
    data.assets, data.transactions, data.stockOrders, closeDate
  ).byPurchase;
  const rows: CarryOverRow[] = [];

  for (const metric of metricsAt(
    data.assets, data.transactions, data.prices, closeDate, funding, closeDate >= todayIso(),
    copyBalanceSnapshots(data.periods)
  )) {
    // The Bourse row is replaced by its per-symbol rows below.
    if (metric.asset.name === "بورس") continue;
    const value = Math.max(0, metric.marketValue);
    if (value <= 0) continue;
    const quantity = metric.quantity > 0 ? metric.quantity : 1;
    rows.push({
      key: `asset:${metric.asset.id}`,
      kind: "asset",
      assetId: metric.asset.id,
      label: metric.asset.name,
      quantity,
      price: value / quantity,
    });
  }

  for (const metric of stockMetrics(
    data.stockOrders, data.stockPrices, data.stockDividends, funding, closeDate
  )) {
    if (isKianSymbol(metric.symbol) || metric.quantity <= 0 || metric.value <= 0) continue;
    rows.push({
      key: `stock:${metric.symbol}`,
      kind: "stock",
      symbol: metric.symbol,
      label: metric.symbol,
      quantity: metric.quantity,
      price: metric.value / metric.quantity,
    });
  }

  return rows;
}

/** Returns an error message in Persian, or null when the close date is usable. */
export function validatePeriodClose(periods: PortfolioPeriod[], closeDate: string): string | null {
  const open = openPeriod(periods);
  if (!open) return "هیچ دوره بازی برای بستن وجود ندارد.";
  if (!validIsoDate(closeDate)) return "تاریخ پایان دوره نامعتبر است.";
  if (closeDate < open.from) return "تاریخ پایان نباید پیش از شروع دوره باشد.";
  if (closeDate > todayIso()) return "تاریخ پایان دوره نمی‌تواند در آینده باشد.";
  return null;
}

export function validatePeriodStart(periods: PortfolioPeriod[], from: string): string | null {
  if (!validIsoDate(from)) return "تاریخ شروع نامعتبر است.";
  const last = sortedPeriods(periods).at(-1);
  if (last?.to && from <= last.to) return "شروع دوره باید بعد از پایان دوره قبل باشد.";
  if (last && !last.to) return "ابتدا دوره فعلی را ببندید.";
  return null;
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Index-based Persian label so periods read as a sequence. */
export function periodLabel(index: number): string {
  return `دوره ${String(index + 1).replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)])}`;
}

/**
 * The dataset for one period. Periods without carry-over keep the full history,
 * so their opening is the snapshot before `from`. For periods with carry-over,
 * earlier history is dropped and each carried holding enters as a single buy on
 * the day before `from`, priced at its break-even value. That makes the existing
 * period engine use the carried value as the entry cost and base.
 */
export function periodDataset(data: PortfolioData, period: PortfolioPeriod): PortfolioData {
  if (!period.carryOver || !validIsoDate(period.from)) return data;
  const open = addDays(period.from, -1);
  const assetsById = new Map(data.assets.map((asset) => [asset.id, asset]));
  // Copy-trade accounts are valued from snapshots, so their full history stays
  // available and the engine takes the carried balance as their opening value.
  const copyIds = new Set(data.assets.filter((asset) => assetMode(asset) === "copy").map((asset) => asset.id));

  const lots: Transaction[] = [];
  const openingPrices: PriceHistory[] = [];
  const stockLots: StockOrder[] = [];
  const openingStockPrices: StockPrice[] = [];

  for (const row of period.carryOver) {
    if (row.quantity <= 0 || row.price <= 0) continue;
    const total = row.quantity * row.price;
    if (row.kind === "asset" && row.assetId) {
      const asset = assetsById.get(row.assetId);
      if (!asset || copyIds.has(row.assetId)) continue;
      lots.push({
        id: `carry-${period.id}-${row.assetId}`,
        assetId: row.assetId,
        type: "buy",
        quantity: row.quantity,
        unitPrice: row.price,
        totalPrice: total,
        date: open,
        notes: `انتقال از دوره قبل (قیمت سر به سر${isCashAccount(asset) ? "، مانده نقد" : ""})`,
        attachmentIds: [],
        createdAt: "",
      });
      openingPrices.push({ id: `carry-price-${period.id}-${row.assetId}`, assetId: row.assetId, price: row.price, date: open });
    } else if (row.kind === "stock" && row.symbol) {
      stockLots.push({
        id: `carry-${period.id}-${row.symbol}`,
        symbol: row.symbol,
        type: "buy",
        quantity: row.quantity,
        unitPrice: row.price,
        totalPrice: total,
        date: open,
        notes: "انتقال از دوره قبل (قیمت سر به سر)",
      });
      openingStockPrices.push({ id: `carry-price-${period.id}-${row.symbol}`, symbol: row.symbol, price: row.price, date: open });
    }
  }

  return {
    ...data,
    transactions: [
      ...lots,
      ...data.transactions.filter((tx) => validIsoDate(tx.date) && (tx.date > open || copyIds.has(tx.assetId))),
    ],
    prices: [...openingPrices, ...data.prices.filter((entry) => entry.date > open || copyIds.has(entry.assetId))],
    stockOrders: [...stockLots, ...data.stockOrders.filter((order) => order.date > open)],
    stockPrices: [...openingStockPrices, ...data.stockPrices.filter((entry) => entry.date > open)],
    stockDividends: data.stockDividends.filter((dividend) => dividend.date > open),
  };
}

/** Transactions shown for a period: only those dated inside its range. */
export function transactionsInPeriod<T extends { date: string }>(
  items: T[],
  period: PortfolioPeriod | undefined,
): T[] {
  if (!period) return items;
  const to = period.to ?? todayIso();
  return items.filter((item) => validIsoDate(item.date) && item.date >= period.from && item.date <= to);
}

export function newPeriodId(): string {
  return uid("period");
}
