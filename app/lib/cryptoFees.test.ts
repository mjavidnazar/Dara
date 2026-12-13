import assert from "node:assert/strict";
import test from "node:test";
import { resolveFeeAmount } from "./cryptoFees";

test("a typed amount is used as it is", () => {
  assert.equal(resolveFeeAmount({ typed: 5, percent: false, quantity: 600, unitPriceInFeeUnit: 1 }), 5);
});

test("1 percent of 100 USDT is 1 USDT", () => {
  assert.equal(resolveFeeAmount({ typed: 1, percent: true, quantity: 100, unitPriceInFeeUnit: 1 }), 1);
});

test("a percent of the quantity is valued at the unit price in the fee unit", () => {
  // 2% of 10 shares at 1,000 toman each = 200 toman
  assert.equal(resolveFeeAmount({ typed: 2, percent: true, quantity: 10, unitPriceInFeeUnit: 1000 }), 200);
});

test("bad input never produces a negative or NaN fee", () => {
  assert.equal(resolveFeeAmount({ typed: -3, percent: false, quantity: 1, unitPriceInFeeUnit: 1 }), 0);
  assert.equal(resolveFeeAmount({ typed: NaN, percent: true, quantity: 1, unitPriceInFeeUnit: 1 }), 0);
});
