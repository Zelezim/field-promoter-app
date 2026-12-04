import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "../shared/demo.js";
import { billingByStore, billingTotals, pctDiff } from "../shared/billing.js";
import { calcPeriod, change, clip, countStatus, dayCoverage, daySequence, expectedVisits, periodFor, rankPromoters, stockoutAnalysis, storeFrequency, weeklyAgenda } from "../shared/bi.js";

const data = {
  routes: fixture.routes,
  stores: fixture.stores,
  promoters: fixture.people.filter((p) => p.role === "promoter"),
  visits: fixture.visits,
  stockouts: fixture.stockouts,
  dataStart: "2026-10-22",
};
const TODAY = fixture.demoToday;

test("periods: week is 7 days, month 30, custom is ordered, previous has the same length", () => {
  const week = periodFor("week", "2026-11-19");
  assert.deepEqual([week.start, week.end, week.days], ["2026-11-13", "2026-11-19", 7]);
  assert.deepEqual([week.prevStart, week.prevEnd], ["2026-11-06", "2026-11-12"]);
  const month = periodFor("month", "2026-11-19");
  assert.equal(month.days, 30);
  const custom = periodFor("custom", "2026-11-19", "2026-11-10", "2026-11-03");
  assert.deepEqual([custom.start, custom.end, custom.days], ["2026-11-03", "2026-11-10", 8]);
  assert.equal(periodFor("custom", "2026-11-19").days, 7, "custom without dates falls back to the week");
});

test("clip cuts to the first valid data day", () => {
  assert.deepEqual(clip("2026-10-01", "2026-10-31", "2026-10-22"), { start: "2026-10-22", end: "2026-10-31" });
  assert.equal(clip("2026-10-01", "2026-10-10", "2026-10-22"), null);
});

test("expected visits follow the route, one per store per day, biweekly on its parity", () => {
  const camila = fixture.routes.filter((r) => r.promoterId === "promo_camila");
  const thursday = expectedVisits(camila, "2026-11-19", "2026-11-19");
  assert.equal(thursday.length, new Set(thursday.map((v) => v.storeId)).size);
  assert.ok(thursday.some((v) => v.storeId === "store_serra_clara"));
  const weekAfter = expectedVisits(camila, "2026-11-26", "2026-11-26");
  assert.ok(!weekAfter.some((v) => v.storeId === "store_emporio_flores") || thursday.some((v) => v.storeId === "store_emporio_flores"));
  assert.notEqual(
    expectedVisits(camila, "2026-11-19", "2026-11-19").some((v) => v.storeId === "store_emporio_flores"),
    expectedVisits(camila, "2026-11-26", "2026-11-26").some((v) => v.storeId === "store_emporio_flores"),
    "the biweekly store runs on alternate weeks",
  );
});

test("compliance counts only visits that match a planned stop; others are 'outside'", () => {
  const p = periodFor("week", TODAY);
  const all = calcPeriod(data, p.start, p.end);
  assert.ok(all.expected > 0 && all.fulfilled <= all.expected);
  assert.equal(all.compliance, Math.round((all.fulfilled / all.expected) * 100));
  const extra = { id: "x", date: "2026-11-17", storeId: "store_km12", promoterId: "promo_camila", status: "completed" };
  const withExtra = calcPeriod({ ...data, visits: [...data.visits, extra] }, p.start, p.end);
  assert.equal(withExtra.outside, all.outside + 1);
  assert.equal(withExtra.fulfilled, all.fulfilled);
  const before = calcPeriod(data, "2026-09-01", "2026-09-30");
  assert.equal(before.expected, 0);
  assert.equal(before.window, null);
});

test("a missed store shows up as pending", () => {
  const p = periodFor("month", TODAY);
  const result = calcPeriod(data, p.start, p.end);
  assert.ok(result.pendingStores.some((s) => s.storeId === "store_vila_aurora"));
  assert.equal(result.perDay.length, 29, "30 days, clipped to the first valid data day");
});

test("ranking is by compliance and carries the previous period", () => {
  const p = periodFor("week", TODAY);
  const rows = rankPromoters(data, p);
  assert.equal(rows.length, 3);
  for (let i = 1; i < rows.length; i += 1) assert.ok((rows[i - 1].current.compliance ?? -1) >= (rows[i].current.compliance ?? -1));
  assert.ok(rows[0].previous.window);
  assert.deepEqual(change(80, 60), { diff: 20, pct: 33 });
  assert.equal(change(null, 5), null);
});

test("store frequency flags stores that fell behind", () => {
  const p = periodFor("month", TODAY);
  const rows = storeFrequency(data, p, {}, TODAY);
  const vila = rows.find((r) => r.storeId === "store_vila_aurora");
  assert.notEqual(vila.status, "on_track");
  const counts = countStatus(rows);
  assert.equal(counts.on_track + counts.late + counts.never, rows.length);
  assert.ok(rows.every((r) => r.schedule.length > 0));
  assert.ok(rows[0].status !== "on_track" || counts.late + counts.never === 0, "problems first");
});

test("stock-out analysis tallies products, reasons and stores", () => {
  const result = stockoutAnalysis(data, "2026-11-01", "2026-11-19");
  assert.equal(result.total, 7);
  assert.equal(result.products[0].reasons.length >= 1, true);
  assert.equal(result.perDay.reduce((s, d) => s + d.total, 0), 7);
  assert.equal(stockoutAnalysis(data, "2026-11-01", "2026-11-19", { promoterId: "promo_camila" }).total, 7);
  assert.equal(stockoutAnalysis(data, "2026-11-01", "2026-11-19", { promoterId: "promo_henrique" }).total, 0);
  assert.equal(stockoutAnalysis(data, "2026-09-01", "2026-09-30").total, 0);
});

test("day sequence compares planned and done, per promoter", () => {
  const rows = daySequence(data, TODAY);
  const henrique = rows.find((r) => r.promoterId === "promo_henrique");
  assert.equal(henrique.items[0].storeId, "store_atacado_porto");
  assert.equal(henrique.items[0].status, "completed");
  assert.equal(henrique.items[1].status, "open");
  assert.equal(henrique.inOrder, true);
  const early = daySequence(data, "2026-09-03");
  assert.ok(early.every((r) => r.items.every((i) => i.status === "pending")), "before the cut nothing counts as done");
});

test("weekly agenda: Monday to Saturday, morning and afternoon in order", () => {
  const week = weeklyAgenda(data, {});
  assert.deepEqual(week.map((d) => d.weekday), [1, 2, 3, 4, 5, 6]);
  const thursday = week.find((d) => d.weekday === 4);
  assert.deepEqual(thursday.morning.filter((s) => s.promoterId === "promo_camila").map((s) => s.order), [1, 2, 3, 4]);
  assert.ok(weeklyAgenda(data, { promoterId: "promo_beatriz" }).every((d) => d.morning.concat(d.afternoon).every((s) => s.promoterId === "promo_beatriz")));
});

test("day coverage lists planned stops plus ad-hoc and unplanned visits", () => {
  const adhoc = [{ id: "2026-11-19:promo_camila:store_km12", date: TODAY, promoterId: "promo_camila", storeId: "store_km12", adhoc: true, shift: "morning", order: 1 }];
  const visits = [...data.visits, { id: "v", stopId: "2026-11-19:promo_camila:store_km12", date: TODAY, storeId: "store_km12", promoterId: "promo_camila", status: "open", checkinAt: "2026-11-19T10:00:00Z" }];
  const rows = dayCoverage(data, adhoc, visits, TODAY);
  const added = rows.find((r) => r.stop.storeId === "store_km12" && r.stop.promoterId === "promo_camila");
  assert.equal(added.planned, false);
  assert.equal(added.visit.status, "open");
  assert.equal(rows.filter((r) => r.stop.id === added.stop.id).length, 1, "no duplicate row");
  const unplanned = dayCoverage(data, [], [{ id: "u", stopId: "none", date: TODAY, storeId: "store_trevo", promoterId: "promo_beatriz", status: "completed" }], TODAY);
  assert.ok(unplanned.some((r) => r.stop.id === "none" && r.planned === false));
});

test("billing by store: current month, last month and a three-month average", () => {
  assert.equal(pctDiff(110, 100), 10);
  assert.equal(pctDiff(5, 0), null);
  const rows = billingByStore(fixture.invoices, TODAY);
  assert.equal(rows.length, 12);
  const serra = rows.find((r) => r.storeId === "store_serra_clara");
  assert.ok(serra.lastMonth > 0 && serra.current > 0);
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].lastMonth >= r.lastMonth));
  const totals = billingTotals(rows);
  assert.equal(totals.stores, 12);
  assert.equal(totals.lastMonth, rows.reduce((s, r) => s + r.lastMonth, 0));
});
