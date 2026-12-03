import assert from "node:assert/strict";
import test from "node:test";
import { assetDisplayName } from "./portfolio";

test("display name is a label: it falls back to the real name and never replaces it", () => {
  const daric = { name: "داریک", displayName: "صندوق درآمد ثابت" };
  assert.equal(assetDisplayName(daric), "صندوق درآمد ثابت");
  assert.equal(daric.name, "داریک", "identity name is untouched");
  assert.equal(assetDisplayName({ name: "داریک" }), "داریک", "no display name → real name");
  assert.equal(assetDisplayName({ name: "داریک", displayName: "   " }), "داریک", "blank label → real name");
  assert.equal(assetDisplayName(undefined), "");
});
