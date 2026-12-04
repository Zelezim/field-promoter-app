/** Visit lifecycle: check-in, check-out, one open visit per promoter, time in store. */

/** Times and averages are management data. A promoter never sees them. */
export function canSeeTimes(role) {
  return role === "manager";
}

/** In progress: arrived, not left, not closed. */
export function isOpen(visit) {
  return Boolean(visit?.checkinAt) && !visit.checkoutAt && (visit.status ?? "open") === "open";
}

/** The promoter's other open visit, if any (one at a time). */
export function otherOpenVisit(visits, promoterId, exceptStopId) {
  return visits.find((v) => v.promoterId === promoterId && v.stopId !== exceptStopId && isOpen(v)) ?? null;
}

/**
 * Auto check-in: stock, a stock-out or a photo saved without tapping "I'm at the store" makes
 * the arrival the time of that first record (flagged as automatic), so time in store is not lost.
 */
export function autoCheckin(visit, hasRecord, now = new Date().toISOString()) {
  if (visit.checkinAt || !hasRecord) return visit;
  return { ...visit, checkinAt: now, checkinAuto: true };
}

/** Whole minutes between arrival and departure (or now). Null when it cannot be measured. */
export function minutesBetween(arrival, departure = null, now = Date.now()) {
  if (!arrival) return null;
  const start = Date.parse(arrival);
  const end = departure ? Date.parse(departure) : now;
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.round((end - start) / 60000);
}

/** "8 min", "1 h 05 min". */
export function formatDuration(minutes) {
  if (minutes == null) return "—";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** HH:MM exactly as stored (the demo clock has no real time zone). */
export function clockTime(iso) {
  return iso ? String(iso).slice(11, 16) : "—";
}

/** pending | in_progress | done. Only a check-out finishes a visit. */
export function storeState(visit) {
  if (visit?.checkoutAt || visit?.status === "completed") return "done";
  if (visit?.checkinAt) return "in_progress";
  return "pending";
}

/** Stops of one day split by state, keeping route order inside each group. */
export function splitAgenda(stops, visits) {
  const out = { pending: [], in_progress: [], done: [] };
  for (const stop of stops) out[storeState(visits.find((v) => v.stopId === stop.id))].push(stop);
  return out;
}

/** One promoter's day: visited of planned, in progress, and average minutes per finished visit. */
export function daySummary(stops, visits, now = Date.now()) {
  let done = 0;
  let inProgress = 0;
  const minutes = [];
  for (const stop of stops) {
    const visit = visits.find((v) => v.stopId === stop.id);
    const state = storeState(visit);
    if (state === "done") {
      done += 1;
      const m = minutesBetween(visit.checkinAt, visit.checkoutAt, now);
      if (m != null && visit.checkoutAt) minutes.push(m);
    } else if (state === "in_progress") inProgress += 1;
  }
  const avgMinutes = minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null;
  return { planned: stops.length, done, inProgress, measured: minutes.length, avgMinutes };
}
