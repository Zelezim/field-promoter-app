/**
 * Manager desk: visits expected by the route against visits completed, by period and promoter.
 * Rules:
 * - Expected = an active stop of the fixed route on that day (weekly every week; biweekly on its
 *   parity week, the same rule as the agenda). One per store per day.
 * - Every completed visit counts, with no minimum time.
 * - A visit outside the route (store/day with no stop) shows in the numbers but not in the compliance %.
 * - Before `dataStart` nothing counts: it cuts the test visits out of the history.
 */
import { addDays, diffDays, eachDate } from "./dates.js";
import { routeRunsOn, scheduledStops } from "./agenda.js";
import { minutesBetween } from "./visits.js";

/** Current period and the previous one of the same length. kind: week (7 days), month (30 days) or custom. */
export function periodFor(kind, today, from, to) {
  let start;
  let end = today;
  if (kind === "month") start = addDays(today, -29);
  else if (kind === "custom" && from && to) [start, end] = from <= to ? [from, to] : [to, from];
  else start = addDays(today, -6);
  const days = diffDays(end, start) + 1;
  return { start, end, days, prevStart: addDays(start, -days), prevEnd: addDays(start, -1) };
}

/** Clip a period to the first valid data day. Null when the whole period is earlier. */
export function clip(start, end, dataStart) {
  const from = dataStart && dataStart > start ? dataStart : start;
  return from > end ? null : { start: from, end };
}

/** Expected visits: [{ date, storeId, promoterId }]. */
export function expectedVisits(routes, start, end) {
  const seen = new Set();
  const list = [];
  for (const date of eachDate(start, end)) {
    for (const route of routes) {
      if (!routeRunsOn(route, date)) continue;
      const key = `${date}|${route.promoterId}|${route.storeId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ date, storeId: route.storeId, promoterId: route.promoterId });
    }
  }
  return list;
}

const mean = (values) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);
const pct = (part, total) => (total ? Math.round((part / total) * 100) : null);
const minutesOf = (visit) => visit.durationMin ?? minutesBetween(visit.checkinAt, visit.checkoutAt);

/**
 * Indicators for a period. data: { routes, stores, visits, stockouts, dataStart }. filter: { promoterId? }.
 * visits: [{ id, date, storeId, promoterId, status, checkinAt?, checkoutAt?, durationMin? }].
 */
export function calcPeriod(data, start, end, filter = {}) {
  const window = clip(start, end, data.dataStart);
  const routes = data.routes.filter((r) => !filter.promoterId || r.promoterId === filter.promoterId);
  const expected = window ? expectedVisits(routes, window.start, window.end) : [];
  const visits = (window ? data.visits.filter((v) => v.date >= window.start && v.date <= window.end) : [])
    .filter((v) => !filter.promoterId || v.promoterId === filter.promoterId);
  const completed = visits.filter((v) => v.status === "completed");
  const doneKeys = new Set(completed.map((v) => `${v.date}|${v.storeId}`));
  const plannedKeys = new Set(expected.map((e) => `${e.date}|${e.storeId}`));
  const fulfilled = expected.filter((e) => doneKeys.has(`${e.date}|${e.storeId}`));
  const outside = completed.filter((v) => !plannedKeys.has(`${v.date}|${v.storeId}`));
  const stockoutCount = window
    ? (data.stockouts ?? []).filter((s) => s.date >= window.start && s.date <= window.end && (!filter.promoterId || s.promoterId === filter.promoterId)).length
    : 0;
  const perDay = window ? eachDate(window.start, window.end).map((date) => ({
    date,
    planned: expected.filter((e) => e.date === date).length,
    fulfilled: fulfilled.filter((e) => e.date === date).length,
    outside: outside.filter((v) => v.date === date).length,
  })) : [];
  const expectedStores = new Set(expected.map((e) => e.storeId));
  const visitedStores = new Set(completed.map((v) => v.storeId));
  const pending = new Map();
  for (const item of expected) {
    const row = pending.get(item.storeId) ?? { storeId: item.storeId, expected: 0, done: 0 };
    row.expected += 1;
    if (doneKeys.has(`${item.date}|${item.storeId}`)) row.done += 1;
    pending.set(item.storeId, row);
  }
  const nameOf = (id) => data.stores.find((s) => s.id === id)?.name || id;
  return {
    window,
    expected: expected.length,
    fulfilled: fulfilled.length,
    compliance: pct(fulfilled.length, expected.length),
    completed: completed.length,
    outside: outside.length,
    storesExpected: expectedStores.size,
    storesVisited: visitedStores.size,
    storesCovered: [...expectedStores].filter((id) => visitedStores.has(id)).length,
    avgMinutes: mean(completed.map(minutesOf).filter((m) => m != null && m >= 0)),
    stockouts: stockoutCount,
    perDay,
    pendingStores: [...pending.values()]
      .filter((row) => row.done < row.expected)
      .map((row) => ({ ...row, name: nameOf(row.storeId) }))
      .sort((a, b) => (b.expected - b.done) - (a.expected - a.done) || a.name.localeCompare(b.name, "pt")),
  };
}

/** Ranking by compliance. No expected visits goes last. */
export function rankPromoters(data, period, filter = {}) {
  return data.promoters
    .filter((p) => (!filter.promoterId || p.id === filter.promoterId) && data.routes.some((r) => r.promoterId === p.id))
    .map((p) => ({
      promoterId: p.id,
      name: p.name,
      current: calcPeriod(data, period.start, period.end, { promoterId: p.id }),
      previous: calcPeriod(data, period.prevStart, period.prevEnd, { promoterId: p.id }),
    }))
    .sort((a, b) => (b.current.compliance ?? -1) - (a.current.compliance ?? -1) || b.current.fulfilled - a.current.fulfilled || a.name.localeCompare(b.name, "pt"));
}

/** For "vs previous period". */
export function change(current, previous) {
  if (current == null || previous == null) return null;
  return { diff: current - previous, pct: previous ? Math.round(((current - previous) / previous) * 100) : null };
}

/** Visits per week a store gets from the route (biweekly counts half). */
const perWeek = (routes) => routes.reduce((sum, r) => sum + (r.frequency === "biweekly" ? 0.5 : 1), 0);

/**
 * State of each routed store in the period: "never" (no visit since the cut, or a gap above twice the
 * expected), "late" (a planned day passed with no visit after it), "on_track".
 */
export function storeFrequency(data, period, filter, today) {
  const routes = data.routes.filter((r) => !filter.promoterId || r.promoterId === filter.promoterId);
  const window = clip(period.start, period.end, data.dataStart);
  const expected = window ? expectedVisits(routes, window.start, window.end) : [];
  const completed = window ? data.visits.filter((v) => v.status === "completed" && v.date >= window.start && v.date <= window.end) : [];
  const lastVisit = new Map();
  for (const v of data.visits) if (v.status === "completed" && v.date <= today && (lastVisit.get(v.storeId) ?? "") < v.date) lastVisit.set(v.storeId, v.date);
  const fourWeeks = addDays(today, -28);
  const since = data.dataStart && data.dataStart > fourWeeks ? data.dataStart : fourWeeks;
  const overdue = since < today ? expectedVisits(routes, since, today).filter((e) => e.date < today) : [];
  const byStore = new Map();
  for (const r of routes) byStore.set(r.storeId, [...(byStore.get(r.storeId) ?? []), r]);
  const rows = [...byStore.entries()].map(([storeId, list]) => {
    const mine = expected.filter((e) => e.storeId === storeId);
    const doneDays = new Set(completed.filter((v) => v.storeId === storeId).map((v) => v.date));
    const fulfilled = mine.filter((e) => doneDays.has(e.date)).length;
    const last = lastVisit.get(storeId) ?? null;
    const daysWithout = last ? diffDays(today, last) : null;
    const weekly = perWeek(list);
    const interval = weekly > 0 ? Math.round(7 / weekly) : null;
    const dueDate = overdue.filter((e) => e.storeId === storeId).map((e) => e.date).sort().pop() ?? null;
    let status = "on_track";
    if (!last && dueDate) status = "never";
    else if (last && interval && daysWithout > Math.max(2 * interval, 7)) status = "never";
    else if (dueDate && (!last || last < dueDate)) status = "late";
    return {
      storeId,
      name: data.stores.find((s) => s.id === storeId)?.name || storeId,
      promoterId: list[0].promoterId,
      expected: mine.length,
      fulfilled,
      compliance: pct(fulfilled, mine.length),
      lastVisit: last,
      daysWithout,
      status,
      lateSince: status === "late" ? dueDate : null,
      schedule: list.map((r) => ({ weekday: r.weekday, shift: r.shift, order: r.order, frequency: r.frequency }))
        .sort((a, b) => a.weekday - b.weekday || (a.shift === b.shift ? a.order - b.order : a.shift === "morning" ? -1 : 1)),
    };
  });
  const weight = { never: 0, late: 1, on_track: 2 };
  return rows.sort((a, b) => weight[a.status] - weight[b.status] || (b.daysWithout ?? 9999) - (a.daysWithout ?? 9999) || a.name.localeCompare(b.name, "pt"));
}

export const countStatus = (rows) => {
  const out = { on_track: 0, late: 0, never: 0 };
  for (const row of rows) if (row.status in out) out[row.status] += 1;
  return out;
};

/** Stock-outs in a period: per day, product, reason and store. */
export function stockoutAnalysis(data, start, end, filter = {}) {
  const window = clip(start, end, data.dataStart);
  if (!window) return { window: null, total: 0, stores: 0, perDay: [], products: [], reasons: [], storesList: [] };
  const rows = (data.stockouts ?? []).filter((s) => s.date >= window.start && s.date <= window.end && (!filter.promoterId || s.promoterId === filter.promoterId));
  const tally = (keyOf, labelOf, withReasons = false) => {
    const map = new Map();
    for (const row of rows) {
      const id = keyOf(row);
      const item = map.get(id) ?? { id, label: labelOf(row), n: 0, stores: new Set(), reasons: new Map() };
      item.n += 1;
      item.stores.add(row.storeId);
      if (withReasons) item.reasons.set(row.reason || "none", (item.reasons.get(row.reason || "none") ?? 0) + 1);
      map.set(id, item);
    }
    return [...map.values()]
      .map((item) => ({
        id: item.id, label: item.label, n: item.n, stores: item.stores.size,
        ...(withReasons ? { reasons: [...item.reasons].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n) } : {}),
      }))
      .sort((a, b) => b.n - a.n || String(a.label).localeCompare(String(b.label), "pt"));
  };
  return {
    window,
    total: rows.length,
    stores: new Set(rows.map((r) => r.storeId)).size,
    perDay: eachDate(window.start, window.end).map((date) => ({ date, total: rows.filter((r) => r.date === date).length })),
    products: tally((r) => r.sku, (r) => r.sku, true),
    reasons: tally((r) => r.reason || "none", (r) => r.reason || null),
    storesList: tally((r) => r.storeId, (r) => data.stores.find((s) => s.id === r.storeId)?.name || r.storeId),
  };
}

/**
 * Planned against done in one day, per promoter. Planned: morning before afternoon, then the order.
 * Done: that day's visits by arrival time. `inOrder` says whether the done sequence followed the plan.
 */
export function daySequence(data, day, filter = {}) {
  const beforeCut = Boolean(data.dataStart && day < data.dataStart);
  return data.promoters
    .filter((p) => !filter.promoterId || p.id === filter.promoterId)
    .map((promoter) => {
      const planned = scheduledStops(data.routes, promoter.id, day);
      const done = beforeCut ? [] : data.visits
        .filter((v) => v.promoterId === promoter.id && v.date === day)
        .sort((a, b) => String(a.checkinAt ?? "9").localeCompare(String(b.checkinAt ?? "9")));
      const doneIndex = new Map(done.map((v, i) => [v.storeId, i + 1]));
      const plannedIds = new Set(planned.map((s) => s.storeId));
      const items = planned.map((stop, i) => {
        const visit = done.find((v) => v.storeId === stop.storeId) ?? null;
        return {
          storeId: stop.storeId, shift: stop.shift, order: stop.order, planned: i + 1,
          done: doneIndex.get(stop.storeId) ?? null,
          status: visit ? visit.status : "pending",
          arrival: visit?.checkinAt ?? null, departure: visit?.checkoutAt ?? null, minutes: visit ? minutesOf(visit) : null,
        };
      });
      const outside = done.filter((v) => !plannedIds.has(v.storeId)).map((v) => ({ storeId: v.storeId, done: doneIndex.get(v.storeId), status: v.status, arrival: v.checkinAt ?? null }));
      const sequence = items.filter((i) => i.done != null).sort((a, b) => a.done - b.done).map((i) => i.planned);
      const inOrder = sequence.every((n, i) => i === 0 || n > sequence[i - 1]);
      return {
        promoterId: promoter.id, name: promoter.name, items, outside,
        finished: items.filter((i) => i.status === "completed").length,
        inOrder: sequence.length > 1 ? inOrder : null,
      };
    })
    .filter((row) => row.items.length || row.outside.length);
}

/** Weekly route, Monday to Saturday (Sunday only if it has a stop): per day, morning and afternoon in order. */
export function weeklyAgenda(data, filter = {}, statusByStore = new Map()) {
  const routes = data.routes.filter((r) => !filter.promoterId || r.promoterId === filter.promoterId);
  const days = [1, 2, 3, 4, 5, 6];
  if (routes.some((r) => r.weekday === 7)) days.push(7);
  const name = (id) => data.stores.find((s) => s.id === id)?.name || id;
  return days.map((weekday) => {
    const shift = (which) => routes
      .filter((r) => r.weekday === weekday && r.shift === which)
      .sort((a, b) => a.order - b.order || name(a.storeId).localeCompare(name(b.storeId), "pt"))
      .map((r) => ({ storeId: r.storeId, name: name(r.storeId), order: r.order, biweekly: r.frequency === "biweekly", promoterId: r.promoterId, status: statusByStore.get(r.storeId) ?? null }));
    return { weekday, morning: shift("morning"), afternoon: shift("afternoon") };
  });
}

/**
 * Coverage of one day, for the map list: every stop planned for that day plus visits that had no stop
 * (ad-hoc or outside the route). `visits` already merges history and what happened in this session.
 */
export function dayCoverage(data, adhocStops, visits, day, filter = {}) {
  const planned = data.promoters
    .filter((p) => !filter.promoterId || p.id === filter.promoterId)
    .flatMap((p) => scheduledStops(data.routes, p.id, day));
  const extra = adhocStops.filter((s) => s.date === day && (!filter.promoterId || s.promoterId === filter.promoterId));
  const stops = [...planned, ...extra];
  const ids = new Set(stops.map((s) => s.id));
  const rows = stops.map((stop) => ({ stop, visit: visits.find((v) => v.stopId === stop.id) ?? null, planned: !stop.adhoc }));
  for (const visit of visits) {
    if (visit.date !== day || ids.has(visit.stopId) || (filter.promoterId && visit.promoterId !== filter.promoterId)) continue;
    rows.push({ stop: { id: visit.stopId, storeId: visit.storeId, promoterId: visit.promoterId, shift: "morning", order: 99 }, visit, planned: false });
  }
  return rows.sort((a, b) => a.stop.promoterId.localeCompare(b.stop.promoterId) || (a.visit?.checkinAt ?? "9").localeCompare(b.visit?.checkinAt ?? "9") || a.stop.order - b.stop.order);
}

