export type AssetCategory =
  | "بورس"
  | "گواهی سپرده مس"
  | "گواهی سپرده میلگرد"
  | "صندوق درآمد ثابت"
  | "نقد"
  | "کپی ترید"
  | "طلا آبشده"
  | "تتر"
  | "خودرو"
  | string;

export interface Asset {
  id: string;
  /** Identity: imports, symbol matching and rules use this name. */
  name: string;
  /** Optional label shown in the interface only; never used for matching. */
  displayName?: string;
  symbol?: string;
  category: AssetCategory;
  unit?: string;
  currentPrice: number;
  color: string;
  notes?: string;
  annualInterestRate?: number;
  copyUsdBalance?: number;
  copyUsdRate?: number;
  /**
   * Crypto coin: the asset whose unit prices this coin (e.g. tether or BNB).
   * Coin prices (currentPrice and price history) are stored in that base unit;
   * the base asset's own toman price converts them to toman.
   */
  baseAssetId?: string;
  /** A currency unit other coins can be priced in (tether, BNB…). Tether-category assets count too. */
  isCurrencyUnit?: boolean;
  lastValuationAt?: string;
  createdAt: string;
  isDepositCertificate?: boolean;
  depositSymbol?: string;
}

export interface Attachment {
  id: string;
  transactionId: string;
  name: string;
  type: string;
  size: number;
  data: string;
}

export type PurchaseCapitalType = "new_capital" | "reinvestment";

export interface Transaction {
  id: string;
  assetId: string;
  type: "buy" | "sell";
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  date: string;
  notes?: string;
  attachmentIds: string[];
  destinationAssetId?: string;
  sourceAssetId?: string;
  // External cash flows are distinct from trades, internal transfers and balance corrections.
  // Existing unclassified records remain unclassified until the owner reviews them.
  kind?: "trade" | "interest" | "balance_adjustment" | "transfer" | "fee"
    | "opening_capital" | "capital_in" | "capital_out" | "stock_dividend";
  linkedTransactionId?: string;
  stockDividendId?: string;
  /** New outside capital, or automatic reinvestment of prior sale proceeds; unmarked legacy records remain unchanged. */
  purchaseCapitalType?: PurchaseCapitalType;
  /** Crypto coin trades only: price per coin in the coin's base unit (e.g. USDT), at trade time. */
  baseUnitPrice?: number;
  /** Crypto coin buys only: fee paid with the purchase. See cryptoFees.ts for how each unit is applied. */
  fee?: {
    amount: number;
    unit: "asset" | "base" | "toman";
    /** Quantity and base-unit price as typed, before a coin fee changed the recorded quantity and price. */
    /** Set when the fee was typed as a percent of the quantity. */
    percent?: number;
    grossQuantity?: number;
    /** Price per unit as typed, in the trade's price unit (toman, or the base unit for coins). */
    grossUnitPrice?: number;
    grossBaseUnitPrice?: number;
  };
  createdAt: string;
}

export interface PriceHistory {
  id: string;
  assetId: string;
  price: number;
  date: string;
}

export interface StockOrder {
  id: string;
  symbol: string;
  type: "buy" | "sell";
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  date: string;
  time?: string;
  notes?: string;
  commission?: number;
  sourceKey?: string;
  sourceAssetId?: string;
  /** New outside capital, or automatic reinvestment of prior sale proceeds; unmarked legacy records remain unchanged. */
  purchaseCapitalType?: PurchaseCapitalType;
}

export interface StockPrice {
  id: string;
  symbol: string;
  price: number;
  date: string;
}

export interface StockDividend {
  id: string;
  symbol: string;
  amount: number;
  date: string;
  status: "pending" | "paid";
  // Explicitly confirmed receipt outside the accounts tracked in this portfolio.
  receivedOutside?: boolean;
  notes?: string;
}

export interface AppSettings {
  seeded: boolean;
  sampleCleared: boolean;
  currency: "تومان";
  cashFundsMigrated?: boolean;
  hamiStatementLedgerMigrated?: boolean;
  bankClearingHidden?: boolean;
  kianStockMigrated?: boolean;
  // Bourse symbols that are fixed-income funds; their history lives on a dedicated asset.
  fixedIncomeSymbols?: string[];
  // Presentation order of transactions and stock orders within each date.
  // This is not a trade timestamp or evidence of the real settlement sequence.
  transactionDayOrder?: Record<string, string[]>;
}

/**
 * One holding carried into a period at break-even: its entry value equals its
 * value at the previous period's close. `key` identifies the holding:
 * `asset:<assetId>` for non-stock assets, `stock:<symbol>` for Bourse symbols.
 */
export interface CarryOverRow {
  key: string;
  kind: "asset" | "stock";
  assetId?: string;
  symbol?: string;
  label: string;
  quantity: number;
  price: number;
}

export interface PortfolioPeriod {
  id: string;
  label: string;
  from: string;
  /** Undefined while the period is still open. */
  to?: string;
  /** Undefined for the first period: its opening is the snapshot before `from`. */
  carryOver?: CarryOverRow[];
  createdAt: string;
}

export interface PortfolioData {
  version: 1;
  assets: Asset[];
  transactions: Transaction[];
  prices: PriceHistory[];
  attachments: Attachment[];
  settings: AppSettings;
  stockOrders: StockOrder[];
  stockPrices: StockPrice[];
  stockDividends: StockDividend[];
  periods?: PortfolioPeriod[];
}

export interface AssetMetric {
  asset: Asset;
  /** Copy-trade only: profit of the USD/tether balance itself, excluding the toman rate effect. */
  usdProfit?: number;
  /** Crypto coin only: value and growth measured in the base unit (e.g. tether). */
  baseValue?: number;
  /** Crypto coin only: the price used for valuation, in its base unit. */
  basePrice?: number;
  baseProfit?: number;
  baseProfitPercent?: number;
  /** Crypto coin only: average cost per unit in its base unit (also the base-unit break-even price). */
  baseAverageCost?: number;
  /** Market value in the currency the asset is priced in (base unit of a coin, dollars of a copy balance, the coin itself for tether). */
  currencyValue?: number;
  /** Name of that currency, e.g. "تتر" or "دلار". */
  currencyUnit?: string;
  quantity: number;
  averageCost: number;
  costBasis: number;
  marketValue: number;
  realizedProfit: number;
  unrealizedProfit: number;
  totalProfit: number;
  profitPercent: number;
  /** Denominator of profitPercent; only fresh outside-funded portions of purchases are counted. */
  returnCapitalBase: number;
  freshCapital: number;
  capitalRoi: number;
  totalGrossBuys: number;
  totalGrossSells: number;
  netCashInvested: number;
  isRiskFree: boolean;
}

export interface StockSymbolMetric {
  symbol: string;
  quantity: number;
  average: number;
  price: number;
  value: number;
  purchases: number;
  sales: number;
  cost: number;
  realized: number;
  unrealized: number;
  paidDividend: number;
  pendingDividend: number;
  profit: number;
  profitPercent: number;
  /** Denominator of profitPercent and soldReturn; includes only fresh outside-funded portions. */
  returnCapitalBase: number;
  soldReturn: number;
  freshCapital: number;
  capitalRoi: number;
  isRiskFree: boolean;
}

// Preview rows produced by the commodity certificate statement parser.
export interface DepositCertTradeItem {
  id: string;
  date: string;
  jalaliDate: string;
  symbol: string;
  type: "buy" | "sell";
  grossAmount: number;
  commission: number;
  netAmount: number;
  quantity: number;
  unitPrice: number;
  assetId?: string;
  assetName?: string;
  status: "new" | "duplicate";
  sourceKey: string;
  selected: boolean;
  tradesCount: number;
  individualDocNos: string[];
  feeBreakdown: Record<string, number>;
}

export interface DepositCertStorageFeeItem {
  id: string;
  date: string;
  jalaliDate: string;
  symbol: string;
  amount: number;
  docNo: string;
  assetId?: string;
  assetName?: string;
  status: "new" | "duplicate";
  selected: boolean;
  applyAs: "cost_basis";
}

export interface DepositCertCashTransferItem {
  id: string;
  date: string;
  jalaliDate: string;
  direction: "deposit" | "withdraw";
  amount: number;
  docNo: string;
  selected: boolean;
}

export interface DepositCertImportResult {
  trades: DepositCertTradeItem[];
  storageFees: DepositCertStorageFeeItem[];
  cashTransfers: DepositCertCashTransferItem[];
  accountName?: string;
  nationalCode?: string;
}

export interface BourseSummary {
  currentValue: number;
  currentCost: number;
  currentProfit: number;
  currentProfitPercent: number;
  purchases: number; // Historical total, including reinvestment buys.
  /** Denominator of realized and total return ratios; includes only fresh outside-funded portions. */
  returnCapitalBase: number;
  sales: number;
  peakOpenCost: number; // Maximum combined cost basis of shares held at a day's close.
  peakOpenCostDate: string | null; // First day the maximum was reached.
  realizedProfit: number;
  realizedCost: number; // Cost of sold shares (informational; not the realized ratio's denominator).
  realizedReturnPercent: number; // Realized profit / returnCapitalBase.
  unrealizedProfit: number;
  paidDividends: number;
  pendingDividends: number;
  totalDividends: number;
  toDateProfit: number;
  toDateReturnPercent: number; // Total profit / returnCapitalBase.
  hamiBalance: number;
}
