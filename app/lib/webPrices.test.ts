import assert from "node:assert/strict";
import test from "node:test";
import {
  parseArzTomanRow,
  parseShakhesbanLastTrade,
  parseTgjuCurrentRate,
  rialToToman,
  webPriceKeyFor,
} from "./webPrices";

// Structure follows the shakhesban certificate table: symbol, description, commodity, last trade,
// change, time, then the day's first/low/high/average/settle and volume columns.
const shakhesbanHtml = `
<table>
<tr><th>نماد</th><th>شرح قرارداد</th><th>کالا</th><th>آخرین معامله</th></tr>
<tr><td>CopperCthd</td><td>گواهی سپرده پیوسته مس کاتد</td><td>مس کاتد</td><td>30,400,110</td>
<td>-312,163 (-1.02%)</td><td>12:30:32</td><td>31,300,000</td><td>30,400,110</td><td>31,300,000</td></tr>
<tr><td>SteelRebar</td><td>گواهی سپرده پیوسته میلگرد</td><td>میلگرد</td><td>۱٬۰۷۱٬۹۵۰</td>
<td>-1,288 (-0.12%)</td><td>12:30:26</td></tr>
<tr><td>Bitumen</td><td>گواهی سپرده پیوسته قیر</td><td>قیر</td><td>1,155,000</td><td>-9,475 (-0.81%)</td><td>12:29:41</td></tr>
</table>`;

test("the last-trade price of a certificate is read, not its change or time", () => {
  assert.equal(parseShakhesbanLastTrade(shakhesbanHtml, "CopperCthd"), 30400110);
  assert.equal(parseShakhesbanLastTrade(shakhesbanHtml, "Bitumen"), 1155000);
});

test("Persian digits and thousand separators are accepted", () => {
  assert.equal(parseShakhesbanLastTrade(shakhesbanHtml, "SteelRebar"), 1071950);
});

test("a symbol that is not on the page gives no price", () => {
  assert.equal(parseShakhesbanLastTrade(shakhesbanHtml, "ZincIngot"), undefined);
});

const tgjuHtml = `
<h2>طلای 18 عیار / 750 در یک نگاه</h2>
<table><tr><td>نرخ فعلی</td><td>265,255,000</td></tr>
<tr><td>بالاترین قیمت روز</td><td>268,355,000</td></tr></table>`;

test("tgju's current rate is the 18k gold rate in rials", () => {
  assert.equal(parseTgjuCurrentRate(tgjuHtml), 265255000);
  assert.equal(parseTgjuCurrentRate("<p>no table here</p>"), undefined);
});

test("rials are converted to tomans (10 rials = 1 toman)", () => {
  assert.equal(rialToToman(265255000), 26525500);
  assert.equal(rialToToman(30400110), 3040011);
});

test("assets follow the right source by their real name or deposit symbol", () => {
  assert.equal(webPriceKeyFor({ name: "طلا آب شده" }), "gold18");
  assert.equal(webPriceKeyFor({ name: "مس", depositSymbol: "مس (تمام نمادهای مس کاتد و مفتول)" }), "copper");
  assert.equal(webPriceKeyFor({ name: "میلگرد", depositSymbol: "میلگرد (تمام نمادهای میلگرد بورس کالا)" }), "rebar");
  assert.equal(webPriceKeyFor({ name: "قیر" }), "bitumen");
  assert.equal(webPriceKeyFor({ name: "روی", depositSymbol: "روی (شمش روی)" }), "zinc");
});

test("other assets do not follow any automatic source", () => {
  assert.equal(webPriceKeyFor({ name: "طلا و مسکوکات" }), undefined);
  assert.equal(webPriceKeyFor({ name: "بیت‌کوین" }), undefined);
});

// Structure follows the public price table on console.arzdigital.com (toman column first).
const arzHtml = `
<table>
<tr><th>دارایی</th><th>تومان</th><th>دلار</th><th>تغییر تومانی ۲۴ ساعت</th></tr>
<tr><td>طلای ۱۸ عیار</td><td>۲۶٬۳۸۹٬۰۰۰</td><td>۸۸٫۱۱</td></tr>
<tr><td>تتر (USDT)</td><td>۳۰۲٬۳۲۵</td><td>۰٫۹۹۸۶</td><td>‎−۱٫۱۰٪</td></tr>
</table>`;

test("the tether toman price is read from its row and is already in tomans", () => {
  assert.equal(parseArzTomanRow(arzHtml, "تتر"), 302325);
  assert.equal(parseArzTomanRow(arzHtml, "بیت‌کوین"), undefined);
});

test("tether assets follow the tether source (by name or category)", () => {
  assert.equal(webPriceKeyFor({ name: "تتر" }), "tether");
  assert.equal(webPriceKeyFor({ name: "دلار دیجیتال", category: "تتر" }), "tether");
});
