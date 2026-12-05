// Automatic prices from public pages. Both sources publish rials; the app stores tomans.
//  - shakhesban.com (Bourse of Commodities deposit certificates): "آخرین معامله" (last trade).
//  - tgju.org (18k gold per gram): "نرخ فعلی" (current rate), in rials.
//  - console.arzdigital.com (USDT): the "تتر (USDT)" row of the public price table, already in tomans.

export type WebPriceKey = "copper" | "rebar" | "bitumen" | "zinc" | "gold18" | "tether";

type WebPriceSource = {
  label: string;
  url: string;
  unit: "rial" | "toman";
  symbol?: string;
  row?: string;
};

export const WEB_PRICE_SOURCES: Record<WebPriceKey, WebPriceSource> = {
  copper: { label: "مس کاتد (گواهی سپرده)", url: "https://www.shakhesban.com/ime/gavahi", unit: "rial", symbol: "CopperCthd" },
  rebar: { label: "میلگرد (گواهی سپرده)", url: "https://www.shakhesban.com/ime/gavahi", unit: "rial", symbol: "SteelRebar" },
  bitumen: { label: "قیر (گواهی سپرده)", url: "https://www.shakhesban.com/ime/gavahi", unit: "rial", symbol: "Bitumen" },
  zinc: { label: "شمش روی (گواهی سپرده)", url: "https://www.shakhesban.com/ime/gavahi", unit: "rial", symbol: "ZincIngot" },
  gold18: { label: "طلای ۱۸ عیار (هر گرم)", url: "https://www.tgju.org/profile/geram18", unit: "rial" },
  tether: { label: "تتر (تومان)", url: "https://console.arzdigital.com/", unit: "toman", row: "تتر" },
};

const toEnglishDigits = (value: string) =>
  value.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const stripTags = (html: string) =>
  toEnglishDigits(html.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim());

const parseRial = (text: string): number | undefined => {
  const cleaned = text.replace(/[,،٬]/g, "").trim();
  if (!/^\d+$/.test(cleaned)) return undefined;
  const value = Number(cleaned);
  return value > 0 ? value : undefined;
};

/** Last-trade rial price of a symbol in the shakhesban certificate table. */
export function parseShakhesbanLastTrade(html: string, symbol: string): number | undefined {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  for (const row of rows) {
    const cells = (row.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map(stripTags);
    const index = cells.findIndex((cell) => cell === symbol);
    if (index < 0) continue;
    // The first plain number after the symbol and the description is the last trade;
    // change ("-312,163 (-1.02%)") and time cells are not plain numbers.
    for (const cell of cells.slice(index + 1)) {
      const value = parseRial(cell);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

/** Toman price of a coin in the public price table on console.arzdigital.com (the row starts with its name). */
export function parseArzTomanRow(html: string, rowLabel: string): number | undefined {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  for (const row of rows) {
    const cells = (row.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map(stripTags);
    if (!cells[0]?.startsWith(rowLabel)) continue;
    // Column order: name, toman price, dollar price, 24h change, updated.
    for (const cell of cells.slice(1)) {
      const value = parseRial(cell);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

/** Current rial rate of the 18k gold profile on tgju. */
export function parseTgjuCurrentRate(html: string): number | undefined {
  const match = toEnglishDigits(html).match(/نرخ فعلی\s*<\/t[dh]>\s*<t[dh][^>]*>\s*([\d,]+)\s*<\/t[dh]>/);
  return match ? parseRial(match[1]) : undefined;
}

/** Rials to tomans (10 rials = 1 toman). */
export function rialToToman(rial: number): number {
  return Math.round(rial / 10);
}

/** Which automatic price source (if any) an asset follows. Read-only: names and symbols are not changed. */
export function webPriceKeyFor(asset: { name?: string; depositSymbol?: string; category?: string }): WebPriceKey | undefined {
  const name = String(asset.name ?? "").trim();
  const symbol = String(asset.depositSymbol ?? "").toLowerCase();
  if (name === "تتر" || asset.category === "تتر") return "tether";
  if (name === "طلا آب شده") return "gold18";
  if (/coppercthd|مس کاتد/.test(symbol) || name === "مس") return "copper";
  if (/steelrebar|میلگرد/.test(symbol) || name === "میلگرد") return "rebar";
  if (/bitumen|قیر/.test(symbol) || name === "قیر") return "bitumen";
  if (/zincingot|شمش روی/.test(symbol) || name === "روی") return "zinc";
  return undefined;
}
