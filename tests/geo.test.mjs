import assert from "node:assert/strict";
import test from "node:test";
import { assessPoint, assessVisit, distanceBetween, fitPoints, formatMeters, googleMapsLink, offsetPoint } from "../shared/geo.js";

const store = { lat: -21.25, lng: -44.9 };

test("offsetPoint and distanceBetween agree within a meter or two", () => {
  const moved = offsetPoint(store, 300, 400);
  const d = distanceBetween(store, moved);
  assert.ok(Math.abs(d - 500) <= 2, `got ${d}`);
  assert.equal(distanceBetween(store, null), null);
});

test("formatMeters switches to km and respects the language", () => {
  assert.equal(formatMeters(180), "180 m");
  assert.equal(formatMeters(1234, "en"), "1.2 km");
  assert.equal(formatMeters(1234, "pt"), "1,2 km");
  assert.equal(formatMeters(12500), "13 km");
  assert.equal(formatMeters(null), null);
});

test("a point is far only beyond the limit plus the reported accuracy (capped at 100 m)", () => {
  const near = assessPoint({ ...offsetPoint(store, 100, 0), accuracyM: 10 }, store);
  assert.equal(near.state, "near");
  const farButBlurry = assessPoint({ ...offsetPoint(store, 220, 0), accuracyM: 90 }, store);
  assert.equal(farButBlurry.state, "near", "150 + 90 covers 220 m");
  const capped = assessPoint({ ...offsetPoint(store, 300, 0), accuracyM: 500 }, store);
  assert.equal(capped.state, "far", "slack never goes above 100 m");
  assert.equal(capped.tolerance, 250);
  assert.equal(capped.imprecise, true);
});

test("states without a point or without a store", () => {
  assert.equal(assessPoint(null, store).state, "no_gps");
  assert.equal(assessPoint({ lat: 1, lng: 1 }, null).state, "no_store");
});

test("a visit alerts when arrival or departure is far", () => {
  const arrivalFar = assessVisit({ checkin: offsetPoint(store, 600, 0), checkout: offsetPoint(store, 10, 0), store });
  assert.equal(arrivalFar.alert, true);
  const departureFar = assessVisit({ checkin: offsetPoint(store, 10, 0), checkout: offsetPoint(store, 0, 700), store });
  assert.equal(departureFar.alert, true);
  const fine = assessVisit({ checkin: offsetPoint(store, 10, 0), checkout: null, store });
  assert.equal(fine.alert, false);
  assert.equal(fine.departure, null);
});

test("google maps links", () => {
  assert.match(googleMapsLink(store), /search\/\?api=1&query=-21\.250000,-44\.900000/);
  assert.match(googleMapsLink(store, offsetPoint(store, 100, 0)), /dir\/\?api=1&origin=.*&destination=.*&travelmode=walking/);
  assert.equal(googleMapsLink(null), null);
});

test("fitPoints keeps every point inside the box and meters to pixels equal on both axes", () => {
  const pts = [store, offsetPoint(store, 800, 300), offsetPoint(store, -50, -20)];
  const fit = fitPoints(pts, 600, 360, 30);
  for (const p of pts) {
    const { x, y } = fit.project(p);
    assert.ok(x >= 30 - 0.5 && x <= 570.5 && y >= 30 - 0.5 && y <= 330.5, `${x},${y}`);
  }
  const a = fit.project(store);
  const b = fit.project(offsetPoint(store, 0, 100));
  assert.ok(Math.abs(b.x - a.x - 100 * fit.scale) < 0.5);
});
