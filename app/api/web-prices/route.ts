import { NextResponse } from "next/server";
import {
  parseArzTomanRow,
  parseShakhesbanLastTrade,
  parseTgjuCurrentRate,
  rialToToman,
  WEB_PRICE_SOURCES,
  type WebPriceKey,
} from "../../lib/webPrices";

export const dynamic = "force-dynamic";

const TIMEOUT_MS = 10_000;

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Dara-Portfolio)",
        Accept: "text/html",
        "Accept-Language": "fa,en;q=0.8",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Keeps the network cause (e.g. ECONNRESET, ENOTFOUND, timeout) so the failure can be diagnosed. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "خطای ناشناخته";
  if (error.name === "AbortError") return `زمان انتظار تمام شد (${TIMEOUT_MS / 1000} ثانیه)`;
  const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code ?? cause?.message;
  return detail ? `${error.message} (${detail})` : error.message;
}

/** Fetches each source page once and reads every key that lives on it. */
export async function GET() {
  const keys = Object.keys(WEB_PRICE_SOURCES) as WebPriceKey[];
  const urls = [...new Set(keys.map((key) => WEB_PRICE_SOURCES[key].url))];
  const pages = new Map<string, Promise<string>>(urls.map((url) => [url, fetchText(url)]));

  const prices: Partial<Record<WebPriceKey, { toman: number; label: string }>> = {};
  const errors: Partial<Record<WebPriceKey, string>> = {};
  await Promise.all(keys.map(async (key) => {
    const source = WEB_PRICE_SOURCES[key];
    try {
      const html = await pages.get(source.url)!;
      const value = source.symbol
        ? parseShakhesbanLastTrade(html, source.symbol)
        : source.row
          ? parseArzTomanRow(html, source.row)
          : parseTgjuCurrentRate(html);
      if (!value) throw new Error("قیمت در صفحه پیدا نشد");
      const toman = source.unit === "toman" ? value : rialToToman(value);
      prices[key] = { toman, label: source.label };
    } catch (error) {
      errors[key] = describeError(error);
    }
  }));
  return NextResponse.json({ fetchedAt: new Date().toISOString(), prices, errors });
}
