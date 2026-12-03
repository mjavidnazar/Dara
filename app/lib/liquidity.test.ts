import assert from "node:assert/strict";
import test from "node:test";
import { liquidBalances } from "./liquidity";
import type { Asset, AssetMetric } from "./types";

function metric(id: string, name: string, marketValue: number, extra: Partial<Asset> = {}): AssetMetric {
  const asset: Asset = { id, name, category: "سایر", currentPrice: 1, color: "#000", createdAt: "2026-01-01", ...extra };
  return { asset, marketValue } as unknown as AssetMetric;
}

test("liquidity covers bank, Valex, Hami, the deposit ledger and fixed-income funds", () => {
  const metrics = [
    metric("asset-bank", "بانک", 1_750_000_000, { category: "نقد" }),
    metric("asset-valex", "والکس", 900_000_000, { category: "نقد" }),
    metric("asset-hami", "صندوق درآمد ثابت حامی", 21_682_108, { category: "صندوق درآمد ثابت" }),
    metric("asset-deposit-cash", "دفتر گواهی سپرده", 104_050, { category: "دفتر نقدینگی" }),
    metric("asset-daric", "داریک", 1_002_466_392, { category: "صندوق سرمایه‌گذاری", symbol: "داریک" }),
    metric("asset-copper", "مس", 253_000_000, { category: "گواهی سپرده مس" }),
    metric("asset-gold", "طلا آب شده", 0, { category: "طلا آبشده" }),
  ];
  const items = liquidBalances(metrics, ["داریک"]);
  assert.deepEqual(items.map((i) => i.label), ["بانک", "والکس", "صندوق درآمد ثابت حامی", "دفتر گواهی سپرده", "داریک"]);
});

test("without a designated symbol the fund is not liquidity, and zero balances are dropped", () => {
  const items = liquidBalances([
    metric("asset-daric", "داریک", 1_000, { category: "صندوق سرمایه‌گذاری", symbol: "داریک" }),
    metric("asset-bank", "بانک", 0, { category: "نقد" }),
  ], []);
  assert.deepEqual(items, []);
});

test("liquidity shows the display name but still matches fixed-income funds by their real symbol", () => {
  const items = liquidBalances([
    metric("asset-daric", "داریک", 1_002_466_392, { category: "صندوق سرمایه‌گذاری", symbol: "داریک", displayName: "صندوق درآمد ثابت" }),
    metric("asset-bank", "بانک", 1_750_000_000, { category: "نقد", displayName: "حساب اصلی" }),
  ], ["داریک"]);
  assert.deepEqual(items.map((i) => [i.label, i.value]), [["صندوق درآمد ثابت", 1_002_466_392], ["حساب اصلی", 1_750_000_000]]);
});
