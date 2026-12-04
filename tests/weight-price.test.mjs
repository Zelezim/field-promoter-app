import assert from "node:assert/strict";
import test from "node:test";
import { acceptsTyped, isKgUnit, kgHint, kgToPieceText, pieceFactorKg, piecesToKg, quantityText, quantityToStore } from "../shared/weight.js";
import { hasDivergentPrice, maskReais, normalizeNote, normalizeTag, priceRows, priceSummary, suggestTag } from "../shared/price.js";
import { addToBatch, applyBatch, batchIssues } from "../shared/stockout-batch.js";

test("by-weight products: factor only with unit KG and a positive net weight", () => {
  assert.equal(isKgUnit(" kg "), true);
  assert.equal(pieceFactorKg({ unit: "KG", netWeightKg: 3 }), 3);
  assert.equal(pieceFactorKg({ unit: "KG", netWeightKg: null }), null);
  assert.equal(pieceFactorKg({ unit: "KG", netWeightKg: 0 }), null);
  assert.equal(pieceFactorKg({ unit: "UN", netWeightKg: 3 }), null);
  assert.equal(pieceFactorKg({}), null);
});

test("pieces are stored as kg and read back as pieces", () => {
  assert.equal(piecesToKg(14, 3), 42);
  assert.equal(piecesToKg("x", 3), null);
  assert.equal(quantityToStore("13,5", 3), 40.5);
  assert.equal(quantityToStore("7", null), 7);
  assert.equal(quantityToStore("", 3), null);
  assert.equal(quantityText(42, 3), "14");
  assert.equal(quantityText(41, 3), "13.67");
  assert.equal(kgToPieceText(40.5, 3, "pt"), "13,5");
  assert.equal(quantityText(7, null), "7");
  assert.equal(kgHint(42, "en"), "= 42 kg");
  assert.equal(kgHint(42.5, "pt"), "= 42,5 kg");
});

test("typing filter allows two decimals and a comma", () => {
  assert.equal(acceptsTyped("12,5"), true);
  assert.equal(acceptsTyped("12.55"), true);
  assert.equal(acceptsTyped("12,555"), false);
  assert.equal(acceptsTyped("1a"), false);
});

test("price mask reads digits as cents", () => {
  assert.equal(maskReais("1290").value, 12.9);
  assert.equal(maskReais("").value, null);
  assert.equal(maskReais("007").value, 0.07);
  assert.match(maskReais("1290", "pt").text.replace(/\s/g, " "), /R\$ 12,90/);
});

test("price helpers", () => {
  assert.equal(hasDivergentPrice({ price: 0 }), true);
  assert.equal(hasDivergentPrice({ price: "" }), false);
  assert.equal(normalizeTag("too_high"), "too_high");
  assert.equal(normalizeTag("x"), null);
  assert.equal(normalizeNote("  hi  "), "hi");
  assert.equal(normalizeNote("   "), null);
  assert.equal(normalizeNote("x".repeat(300)).length, 200);
  assert.equal(suggestTag(12, 10), "too_high");
  assert.equal(suggestTag(8.9, 10), "too_low");
  assert.equal(suggestTag(10.5, 10), null);
  assert.equal(suggestTag(10, null), null);
});

test("price rows filter, sort and summarise", () => {
  const reports = [
    { id: "1", date: "2026-11-10", storeId: "a", promoterId: "p1", tag: "too_high" },
    { id: "2", date: "2026-11-12", storeId: "b", promoterId: "p2", tag: null },
    { id: "3", date: "2026-11-12", storeId: "a", promoterId: "p1", tag: "too_low" },
  ];
  assert.deepEqual(priceRows(reports, {}).map((r) => r.id), ["2", "3", "1"]);
  assert.deepEqual(priceRows(reports, { promoterId: "p1", from: "2026-11-11" }).map((r) => r.id), ["3"]);
  assert.deepEqual(priceSummary(reports), { total: 3, stores: 2, too_high: 1, too_low: 1, untagged: 1 });
});

test("stock-out batch: needs a reason per product, merges into the visit draft", () => {
  assert.deepEqual(batchIssues([]), ["empty"]);
  let batch = addToBatch([], { sku: "A" });
  batch = addToBatch(batch, { sku: "A" });
  assert.equal(batch.length, 1);
  batch = addToBatch(batch, { sku: "B" });
  assert.deepEqual(batchIssues(batch), ["reason:2"]);
  batch = batch.map((item) => ({ ...item, reason: "supplier" }));
  assert.deepEqual(batchIssues(batch), []);
  const draft = { counts: [{ sku: "A", onHand: 5, facings: 2 }], stockouts: [{ sku: "A", reason: "shelf" }] };
  const merged = applyBatch(draft, batch);
  assert.deepEqual(merged.counts, [{ sku: "A", onHand: 5, facings: 2 }, { sku: "B", onHand: 0, facings: 0 }]);
  assert.deepEqual(merged.stockouts, [{ sku: "A", reason: "supplier" }, { sku: "B", reason: "supplier" }]);
  assert.equal(draft.stockouts[0].reason, "shelf", "the input draft is not mutated");
});
