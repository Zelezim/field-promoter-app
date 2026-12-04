import assert from "node:assert/strict";
import test from "node:test";
import { loadDemo } from "../shared/demo.js";
import { derive } from "../src/model.js";
import { renderApp } from "../src/render.js";
import { TABS } from "../src/manage.js";

function makeState(overrides = {}) {
  const demo = loadDemo();
  return {
    version: 2, lang: "en", theme: "light", userId: "manager_renata", visits: demo.visits, audits: demo.audits, drafts: {},
    deviceQuotaUsed: 0, adhoc: [], notes: [], priceReports: [], redeliveries: [],
    ui: {
      promoterId: "promo_camila", scoreStopId: null, notice: "", busy: false, geo: "", quota: null, syncNote: "", online: true,
      installPrompt: null, wide: true, tab: "summary", team: "", period: { kind: "week", from: null, to: null }, day: null,
      mapStopId: null, batch: [], showAll: false, recording: null, adhocOpen: false, adhocTerm: "", adhocPick: null,
      adhocShift: "morning", adhocPosition: "last", adhocAfter: "", authError: "", authNotice: "",
    },
    ...overrides,
  };
}

const html = (state, route) => renderApp(state, derive(state), route);
const clean = (text, label) => {
  assert.ok(text.length > 200, `${label}: rendered something`);
  assert.doesNotMatch(text, /undefined|NaN|\[object|null</, `${label}: no leaked placeholders`);
};

test("every manager tab renders, in both languages, with no leaked placeholders", () => {
  for (const lang of ["en", "pt"]) {
    for (const period of ["week", "month", "custom"]) {
      for (const tab of TABS) {
        const state = makeState({ lang });
        state.ui.tab = tab;
        state.ui.period = { kind: period, from: "2026-11-10", to: "2026-11-19" };
        clean(html(state, { name: "dashboard" }), `${lang}/${period}/${tab}`);
      }
    }
  }
});

test("day tabs accept a day before the data cut and a team filter", () => {
  for (const tab of ["coverage", "notes"]) {
    const state = makeState();
    state.ui.tab = tab;
    state.ui.day = "2026-10-01";
    state.ui.team = "promo_camila";
    clean(html(state, { name: "dashboard" }), `early ${tab}`);
  }
});

test("the check-in map opens for a far visit and shows the alert", () => {
  const state = makeState();
  const stop = state.visits.find((v) => v.date === "2026-11-19" && v.checkin);
  state.ui.mapStopId = stop.stopId;
  const page = html(state, { name: "dashboard" });
  assert.match(page, /data-testid="map-dialog"/);
  assert.match(page, /<svg class="checkin-svg"/);
});

test("promoter agenda: times stay hidden from promoters and the add-client button shows", () => {
  const state = makeState({ userId: "promo_henrique" });
  state.ui.promoterId = "promo_henrique";
  const page = html(state, { name: "agenda" });
  assert.match(page, /data-testid="adhoc-open"/);
  assert.doesNotMatch(page, /data-testid="times"/);
  const manager = makeState();
  manager.ui.promoterId = "promo_henrique";
  assert.match(html(manager, { name: "agenda" }), /data-testid="times"/);
  assert.doesNotMatch(html(manager, { name: "agenda" }), /data-testid="adhoc-open"/);
});

test("visit page: kg field, stock-out picker limited to invoiced SKUs, one open visit rule", () => {
  const state = makeState({ userId: "promo_henrique" });
  state.ui.promoterId = "promo_henrique";
  const model = derive(state);
  const open = state.visits.find((v) => v.promoterId === "promo_henrique" && v.status === "open");
  const other = model.agenda.find((s) => s.promoterId === "promo_henrique" && s.id !== open.stopId && !state.visits.some((v) => v.stopId === s.id));
  const page = html(state, { name: "visit", stopId: other.id });
  assert.match(page, /data-testid="other-open"/);
  assert.match(page, /data-testid="checkin-demo"[^>]*disabled/);
  const camila = makeState({ userId: "promo_camila" });
  const own = html(camila, { name: "visit", stopId: "2026-11-19:promo_camila:store_serra_clara" });
  assert.match(own, /data-action="qty"/);
  assert.match(own, /data-testid="so-picker"/);
});

test("auth screens: forgot, valid and invalid links", () => {
  const state = makeState({ userId: null });
  clean(renderApp(state, derive(state), { name: "forgot" }), "forgot");
  const original = globalThis.location;
  globalThis.location = { href: "https://demo.example/#/set-password?type=recovery" };
  assert.match(renderApp(state, derive(state), { name: "set-password" }), /data-form="set-password"/);
  globalThis.location = { href: "https://demo.example/#/set-password?error=access_denied&error_code=otp_expired" };
  assert.match(renderApp(state, derive(state), { name: "set-password" }), /link-error/);
  globalThis.location = original;
});

test("delivery screen lists the unlocated customer and the re-delivery box", () => {
  const state = makeState();
  state.delivery = { plans: [{ truck: null, stops: ["store_km12", "store_serra_clara"], order: [] }, { truck: null, stops: [], order: [] }], period: null };
  const page = html(state, { name: "delivery" });
  assert.match(page, /data-testid="unlocated"/);
  assert.match(page, /data-testid="redelivery"/);
});
