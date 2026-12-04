import { addDays } from "../shared/dates.js";
import { agendaFor, indexes, weekSchedule } from "../shared/demo.js";
import { fixture } from "../shared/demo.js";
import { orderShift } from "../shared/adhoc.js";

/** Planned agenda for the demo day plus the stops a promoter added by hand, ordered shift by shift. */
function withAdhoc(planned, adhoc, today) {
  const stops = [...planned, ...adhoc.filter((stop) => stop.date === today && !planned.some((p) => p.id === stop.id))];
  const out = [];
  for (const person of fixture.people.filter((p) => p.role === "promoter")) {
    for (const shift of ["morning", "afternoon"]) {
      out.push(...orderShift(stops.filter((s) => s.promoterId === person.id && s.shift === shift)));
    }
  }
  return out;
}

export function derive(state) {
  const data = fixture;
  const idx = indexes(data);
  return {
    fixture: data,
    user: idx.peopleById[state.userId] || null,
    agenda: withAdhoc(agendaFor(data, state.visits), state.adhoc || [], data.demoToday),
    schedule: weekSchedule(data),
    ...idx,
  };
}

/** Stock-out rows for the manager tabs: history plus what promoters registered in this session. */
export function allStockouts(state, model) {
  const rows = [...model.fixture.stockouts];
  for (const [stopId, draft] of Object.entries(state.drafts || {})) {
    const stop = model.agenda.find((item) => item.id === stopId);
    if (!stop) continue;
    for (const row of draft.stockouts || []) {
      rows.push({ id: `live-${stopId}-${row.sku}`, date: model.fixture.demoToday, storeId: stop.storeId, promoterId: stop.promoterId, sku: row.sku, reason: row.reason, noteId: row.noteId });
    }
  }
  return rows;
}

/** Data bundle for shared/bi.js. */
export function biData(state, model) {
  return {
    routes: model.fixture.routes,
    stores: model.fixture.stores,
    promoters: model.fixture.people.filter((p) => p.role === "promoter"),
    visits: state.visits,
    stockouts: allStockouts(state, model),
    dataStart: "2026-10-22",
  };
}

export function activePromoterId(state, model) {
  if (!model.user) return null;
  if (model.user.role === "promoter") return model.user.id;
  return state.ui.promoterId || "promo_camila";
}

export function stockoutRows(state, model) {
  const start = addDays(model.fixture.demoToday, -14);
  const rows = model.fixture.stockouts.filter(
    (event) => event.date >= start && event.date <= model.fixture.demoToday,
  );
  for (const [stopId, draft] of Object.entries(state.drafts || {})) {
    const stop = model.agenda.find((item) => item.id === stopId);
    if (!stop) continue;
    for (const row of draft.stockouts || []) {
      rows.push({
        id: `live-${stopId}-${row.sku}`,
        date: model.fixture.demoToday,
        storeId: stop.storeId,
        sku: row.sku,
        reason: row.reason,
      });
    }
  }
  return rows;
}

export function isDone(state, stopId) {
  return state.visits.some((visit) => visit.stopId === stopId && visit.status === "completed");
}
