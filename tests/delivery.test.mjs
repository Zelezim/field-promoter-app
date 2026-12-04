import assert from "node:assert/strict";
import test from "node:test";
import {
  applyOrder, buildStops, decodeSharedRoute, defaultPeriod, encodeSharedRoute, filterByPeriod,
  isLocated, isOldPending, itinerary, loadShare, mapsLinks, moveItem, optimizeOrder, owners, referenceDate, roadKm,
} from "../shared/delivery.js";
import { TRUCKS, deliveryStores, demoOrders, redeliveryPool } from "../shared/delivery-demo.js";
import { fixture } from "../shared/demo.js";

const today = "2026-11-19";

test("reference date prefers the load departure over the order date", () => {
  assert.deepEqual(referenceDate({ orderDate: "2026-11-10", departureDate: "2026-11-20" }), { date: "2026-11-20", source: "departure" });
  assert.deepEqual(referenceDate({ orderDate: "2026-11-10" }), { date: "2026-11-10", source: "order" });
  assert.deepEqual(referenceDate({}), { date: null, source: null });
});

test("default period covers 60 days back and a week ahead, so old orders show up", () => {
  assert.deepEqual(defaultPeriod(today), { from: "2026-09-20", to: "2026-11-26" });
  const orders = [
    { id: "a", orderDate: "2026-11-11" },
    { id: "b", orderDate: "2026-11-01", departureDate: "2026-11-20" },
    { id: "c", orderDate: "2026-12-01" },
    { id: "d" },
  ];
  assert.deepEqual(filterByPeriod(orders, defaultPeriod(today)).map((o) => o.id), ["a", "b"]);
  assert.deepEqual(filterByPeriod(orders, { from: "2026-11-20", to: "2026-11-20" }).map((o) => o.id), ["b"]);
});

test("pending orders older than three days are flagged", () => {
  assert.equal(isOldPending({ orderDate: "2026-11-15" }, today), true);
  assert.equal(isOldPending({ orderDate: "2026-11-16" }, today), false);
  assert.equal(isOldPending({ departureDate: "2026-11-20", orderDate: "2026-11-01" }, today), false);
});

test("demo orders become one stop per store with kg summed", () => {
  const orders = demoOrders(fixture);
  const stops = buildStops(orders, deliveryStores(fixture), fixture.demoToday);
  assert.equal(fixture.demoToday, today);
  assert.ok(stops.length >= 8);
  const total = orders.reduce((sum, o) => sum + o.kg, 0);
  assert.equal(Math.round(stops.reduce((sum, s) => sum + s.kg, 0)), Math.round(total));
  assert.ok(stops.some((s) => s.old), "at least one old pending customer");
  for (const s of stops) assert.ok(s.sector);
  const unlocated = stops.filter((s) => !isLocated(s));
  assert.deepEqual(unlocated.map((s) => s.id), ["store_km12"], "one customer was never geocoded");
  assert.ok(stops.filter(isLocated).every((s) => Number.isFinite(s.lat)));
});

test("optimized order is never longer than the given order", () => {
  const plant = { lat: 0, lng: 0 };
  const pts = [[0, 3], [0, 1], [0, 4], [0, 2], [0, 5]].map(([lat, lng], i) => ({ id: `s${i}`, lat: lat / 10, lng: lng / 10 }));
  const tour = (seq) => seq.reduce((acc, s, i) => acc + roadKm(i ? seq[i - 1] : plant, s), 0) + roadKm(seq.at(-1), plant);
  const best = optimizeOrder(pts, plant);
  assert.equal(best.length, pts.length);
  assert.ok(tour(best) <= tour(pts) + 1e-9);
  assert.deepEqual(best.map((s) => s.id), ["s1", "s3", "s0", "s2", "s4"]);
});

test("manual order wins and new stops go to the end", () => {
  const stops = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(applyOrder(stops, ["c", "a"]).map((s) => s.id), ["c", "a", "b"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveItem(["a", "b", "c"], 2, -5), ["c", "a", "b"]);
});

test("a customer belongs to the first route that took it", () => {
  const plans = [{ stops: ["x", "y"] }, { stops: ["y", "z", "gone"] }];
  const owner = owners(plans, new Set(["x", "y", "z"]));
  assert.deepEqual([...owner.entries()], [["x", 0], ["y", 0], ["z", 1]]);
});

test("load share levels and truck capacities", () => {
  assert.deepEqual(loadShare(3825, 4500), { pct: 85, level: "attention" });
  assert.deepEqual(loadShare(1000, 4500), { pct: 22, level: "ok" });
  assert.deepEqual(loadShare(5000, 4500), { pct: 111, level: "over" });
  assert.equal(loadShare(10, 0).level, "none");
  assert.deepEqual(TRUCKS.map((t) => t.capacityKg), [4500, 12000, 9000]);
});

test("itinerary starts at 08:00 and keeps the plant leg apart", () => {
  const stops = [{ lat: -21.2, lng: -44.9 }, { lat: -21.21, lng: -44.9 }];
  const it = itinerary(stops);
  assert.equal(it.rows.length, 2);
  assert.ok(it.rows[0].arrival > "08:00");
  assert.equal(it.rows[0].km, null);
  assert.ok(it.townKm > 0 && it.firstLegKm > 0);
});

test("Google Maps links hold at most 10 points and chain end to start", () => {
  const stops = Array.from({ length: 19 }, (_, i) => ({ lat: -21 - i / 100, lng: -44.9 }));
  const links = mapsLinks(stops);
  assert.deepEqual(links.map((l) => [l.from, l.to]), [[1, 10], [10, 19]]);
  const first = new URL(links[0].url);
  assert.equal(first.searchParams.get("waypoints").split("|").length, 9);
});

test("shared route link round-trips without prices and rejects junk", () => {
  const route = {
    date: today, truck: "Baú Leve", start: "08:00", color: "#a33b2b",
    stops: [{ name: "Mercado Á", address: "Rua 1", city: "Serra Clara", lat: -21.2, lng: -44.9, kg: 120.4, volumes: 9, arrival: "08:40", price: 999 }],
  };
  const code = encodeSharedRoute(route);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const back = decodeSharedRoute(code);
  assert.equal(back.truck, "Baú Leve");
  assert.equal(back.color, "#a33b2b");
  assert.equal(back.stops[0].name, "Mercado Á");
  assert.equal(back.stops[0].kg, 120);
  assert.equal("price" in back.stops[0], false);
  assert.equal(decodeSharedRoute("not-a-route"), null);
  assert.equal(decodeSharedRoute(encodeSharedRoute({ ...route, color: "red;x" })).color, "#2c5aa0");
});

test("a customer without coordinates is delivered but stays off the km chain and the clock", () => {
  const a = { id: "a", lat: -21.2, lng: -44.9, kg: 10 };
  const lost = { id: "lost", lat: null, lng: null, kg: 5 };
  const b = { id: "b", lat: -21.21, lng: -44.91, kg: 10 };
  const withLost = itinerary([a, lost, b]);
  const without = itinerary([a, b]);
  assert.equal(withLost.unlocated, 1);
  assert.deepEqual(withLost.rows.map((r) => [r.n, Boolean(r.unlocated)]), [[1, false], [2, true], [3, false]]);
  assert.equal(withLost.rows[1].arrival, "");
  assert.equal(withLost.rows[2].arrival, without.rows[1].arrival, "the next stop is measured from the last located one");
  assert.equal(withLost.townKm, without.townKm);
  assert.equal(itinerary([lost]).end, "08:00");
  assert.equal(mapsLinks([a, lost, b]).length, 1);
  assert.equal(optimizeOrder([a, lost, b]).length, 2);
});

test("shared route keeps a customer without coordinates and never invents a point", () => {
  const route = { date: today, truck: "T", start: "08:00", color: "#a33b2b", stops: [{ name: "A", lat: -21.2, lng: -44.9, kg: 1 }, { name: "Sem local", lat: null, lng: null, kg: 2 }] };
  const back = decodeSharedRoute(encodeSharedRoute(route));
  assert.equal(back.stops.length, 2);
  assert.equal(back.stops[1].lat, null);
  assert.equal(back.stops[1].lng, null);
});

test("re-delivery pool: orders that already have an invoice and came back", () => {
  const pool = redeliveryPool(fixture);
  assert.deepEqual(Object.keys(pool).sort(), ["48301", "48302"]);
  for (const row of Object.values(pool)) {
    assert.match(row.order.id, /^PV-\d+$/);
    assert.ok(row.order.kg > 0 && row.erp.loadId > 0);
  }
});
