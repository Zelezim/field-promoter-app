import assert from "node:assert/strict";
import test from "node:test";
import { adhocStop, nextAdhocOrder, orderShift, portfolioOf, searchPortfolio } from "../shared/adhoc.js";
import { dayMonth, invoicedSkus, onlyInvoiced, pickerMode } from "../shared/invoiced.js";

const stores = [
  { id: "a", name: "Mercado Água Viva", city: "Serra Clara", address: "Rua Um, 10" },
  { id: "b", name: "Padaria Aurora", city: "Serra Clara", address: "Travessa do Pão, 45" },
  { id: "c", name: "Empório das Flores", city: "Ribeirão das Flores", address: "Avenida das Flores, 800" },
];

test("portfolio is the stores on the promoter's own routes", () => {
  const routes = [{ promoterId: "p1", storeId: "a" }, { promoterId: "p1", storeId: "b" }, { promoterId: "p2", storeId: "c" }];
  assert.deepEqual(portfolioOf(routes, stores, "p1").map((s) => s.id), ["a", "b"]);
});

test("search ignores accents and case, needs every word, and sorts stores already on the agenda last", () => {
  assert.deepEqual(searchPortfolio(stores, "agua viva").map((s) => s.id), ["a"]);
  assert.deepEqual(searchPortfolio(stores, "serra").map((s) => s.id), ["a", "b"]);
  const hit = searchPortfolio(stores, "serra", new Set(["a"]));
  assert.deepEqual(hit.map((s) => [s.id, s.onAgenda]), [["b", false], ["a", true]]);
  assert.equal(searchPortfolio(stores, "flores sul").length, 0);
});

test("ad-hoc stop validation", () => {
  const base = { date: "2026-11-19", promoterId: "p1", store: stores[0], shift: "morning", position: "last", order: 1, addedBy: "p1" };
  const stop = adhocStop(base);
  assert.equal(stop.id, "2026-11-19:p1:a");
  assert.equal(stop.adhoc, true);
  assert.equal(stop.score, 0);
  assert.throws(() => adhocStop({ ...base, shift: "night" }), /shift/);
  assert.throws(() => adhocStop({ ...base, position: "middle" }), /position/);
  assert.throws(() => adhocStop({ ...base, position: "after" }), /after/);
  assert.equal(nextAdhocOrder([{ adhoc: true, order: 2 }, { order: 9 }]), 3);
});

test("shift order: first on top (latest first), after a stop, last at the end, missing reference goes last", () => {
  const route = [{ id: "r1", order: 1 }, { id: "r2", order: 2 }];
  const items = [
    ...route,
    { id: "x1", adhoc: true, position: "first", order: 1 },
    { id: "x2", adhoc: true, position: "first", order: 2 },
    { id: "x3", adhoc: true, position: "after", afterId: "r1", order: 3 },
    { id: "x4", adhoc: true, position: "last", order: 4 },
    { id: "x5", adhoc: true, position: "after", afterId: "gone", order: 5 },
  ];
  assert.deepEqual(orderShift(items).map((s) => s.id), ["x2", "x1", "r1", "x3", "r2", "x5", "x4"]);
});

const invoices = [
  { id: "n1", date: "2026-11-18", storeId: "s", lines: [{ sku: "A" }, { sku: "B" }] },
  { id: "n2", date: "2026-10-01", storeId: "s", lines: [{ sku: "A" }, { sku: "C" }] },
  { id: "n3", date: "2026-05-01", storeId: "s", lines: [{ sku: "D" }] },
  { id: "n4", date: "2026-11-18", storeId: "other", lines: [{ sku: "E" }] },
];

test("invoiced SKUs: only this store, only the last 90 days, newest sale first", () => {
  const map = invoicedSkus(invoices, "s", "2026-11-19", 90);
  assert.deepEqual([...map.keys()].sort(), ["A", "B", "C"]);
  assert.deepEqual(map.get("A"), { lastSale: "2026-11-18", invoices: 2 });
  const catalog = ["A", "B", "C", "D", "E"].map((sku) => ({ sku, name: `Product ${sku}` }));
  assert.deepEqual(onlyInvoiced(catalog, map).map((p) => p.sku), ["A", "B", "C"]);
});

test("picker mode: not loaded, no history, history", () => {
  const catalog = [{ sku: "A", name: "A" }, { sku: "Z", name: "Z" }];
  assert.deepEqual(pickerMode(catalog, null, false), { mode: "all", noHistory: false, canToggle: false });
  assert.deepEqual(pickerMode(catalog, new Map(), false), { mode: "all", noHistory: true, canToggle: false });
  const map = invoicedSkus(invoices, "s", "2026-11-19");
  assert.equal(pickerMode(catalog, map, false).mode, "invoiced");
  assert.equal(pickerMode(catalog, map, true).mode, "all");
  assert.equal(pickerMode(catalog, map, false).total, 1);
});

test("day and month label", () => {
  assert.equal(dayMonth("2026-11-28", "pt"), "28/11");
  assert.equal(dayMonth("2026-11-28", "en"), "28 Nov");
  assert.equal(dayMonth(null), "");
});
