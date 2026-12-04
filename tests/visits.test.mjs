import assert from "node:assert/strict";
import test from "node:test";
import { autoCheckin, canSeeTimes, clockTime, daySummary, formatDuration, isOpen, minutesBetween, otherOpenVisit, splitAgenda, storeState } from "../shared/visits.js";

const open = { stopId: "s1", promoterId: "p1", checkinAt: "2026-11-19T09:00:00Z", status: "open" };
const done = { stopId: "s2", promoterId: "p1", checkinAt: "2026-11-19T10:00:00Z", checkoutAt: "2026-11-19T10:30:00Z", status: "completed" };

test("only managers see times", () => {
  assert.equal(canSeeTimes("manager"), true);
  assert.equal(canSeeTimes("promoter"), false);
});

test("open means arrived, not left, not closed", () => {
  assert.equal(isOpen(open), true);
  assert.equal(isOpen(done), false);
  assert.equal(isOpen({ stopId: "x" }), false);
});

test("one open visit per promoter", () => {
  assert.equal(otherOpenVisit([open, done], "p1", "s3")?.stopId, "s1");
  assert.equal(otherOpenVisit([open, done], "p1", "s1"), null, "the same visit is not 'another'");
  assert.equal(otherOpenVisit([open], "p2", "s3"), null);
});

test("auto check-in stamps the first record and never overwrites a real arrival", () => {
  const stamped = autoCheckin({ stopId: "s5" }, true, "2026-11-19T11:11:00Z");
  assert.equal(stamped.checkinAt, "2026-11-19T11:11:00Z");
  assert.equal(stamped.checkinAuto, true);
  assert.deepEqual(autoCheckin({ stopId: "s5" }, false), { stopId: "s5" });
  assert.equal(autoCheckin(open, true).checkinAt, open.checkinAt);
});

test("minutes and duration text", () => {
  assert.equal(minutesBetween("2026-11-19T10:00:00Z", "2026-11-19T10:08:00Z"), 8);
  assert.equal(minutesBetween("2026-11-19T10:00:00Z", "2026-11-19T09:00:00Z"), null);
  assert.equal(minutesBetween(null), null);
  assert.equal(formatDuration(8), "8 min");
  assert.equal(formatDuration(65), "1 h 05 min");
  assert.equal(formatDuration(null), "—");
  assert.equal(clockTime("2026-11-19T09:02:00Z"), "09:02");
});

test("only a check-out finishes a visit", () => {
  assert.equal(storeState(undefined), "pending");
  assert.equal(storeState(open), "in_progress");
  assert.equal(storeState(done), "done");
});

test("agenda split and day summary", () => {
  const stops = [{ id: "s1" }, { id: "s2" }, { id: "s3" }];
  const split = splitAgenda(stops, [open, done]);
  assert.deepEqual([split.pending.length, split.in_progress.length, split.done.length], [1, 1, 1]);
  const summary = daySummary(stops, [open, done]);
  assert.deepEqual(summary, { planned: 3, done: 1, inProgress: 1, measured: 1, avgMinutes: 30 });
});
