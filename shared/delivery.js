// Delivery planner: pure functions shared by the PWA and the tests.
// Port of the real system's route planner, with fictional data. Distances are
// straight line x road factor; the production app can swap in a routing service.

export const DELIVERY_CONFIG = {
  plant: { label: "Vale Verde plant", lat: -21.205, lng: -44.985 },
  roadFactor: 1.3,
  speedKmh: 45,
  minutesPerStop: 15,
  start: "08:00",
  oldAfterDays: 3,
  lookbackDays: 60,
};

const EARTH_KM = 6371;

export function haversineKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

export function roadKm(a, b, factor = DELIVERY_CONFIG.roadFactor) {
  return haversineKm(a, b) * factor;
}

function shiftDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Date used by the period filter: departure date (order or load), else the order date. */
export function referenceDate(order) {
  const departure = String(order.departureDate || order.loadDeparture || "").slice(0, 10);
  if (departure) return { date: departure, source: "departure" };
  const placed = String(order.orderDate || "").slice(0, 10);
  return { date: placed || null, source: placed ? "order" : null };
}

/** Open orders whose reference date falls inside [from, to]. Old pending orders included. */
export function filterByPeriod(orders, period) {
  if (!period) return orders;
  return orders.filter((order) => {
    const { date } = referenceDate(order);
    return date != null && date >= period.from && date <= period.to;
  });
}

/** Default period: the whole window the nightly job loads, up to a week ahead. */
export function defaultPeriod(today, cfg = DELIVERY_CONFIG) {
  return { from: shiftDays(today, -cfg.lookbackDays), to: shiftDays(today, 7) };
}

/** "Old pending": still no invoice and the reference date is more than N days back. */
export function isOldPending(order, today, days = DELIVERY_CONFIG.oldAfterDays) {
  const { date } = referenceDate(order);
  return Boolean(date) && date < shiftDays(today, -days);
}

/** One stop per customer: kg, volumes, orders, sector; flags customers with an old order. */
export function buildStops(orders, storesById, today) {
  const byStore = new Map();
  for (const order of orders) {
    const store = storesById[order.storeId];
    if (!store) continue;
    const stop = byStore.get(store.id) ?? {
      id: store.id, name: store.name, city: store.city, address: store.address, sector: store.sector || store.city,
      lat: store.lat ?? null, lng: store.lng ?? null, kg: 0, volumes: 0, orderIds: [], old: false,
    };
    stop.kg += Number(order.kg || 0);
    stop.volumes += Number(order.volumes || 0);
    stop.orderIds.push(order.id);
    if (today && isOldPending(order, today)) stop.old = true;
    byStore.set(store.id, stop);
  }
  return [...byStore.values()].sort((a, b) => a.sector.localeCompare(b.sector) || b.kg - a.kg);
}

function nearestNeighbour(stops, start, factor) {
  const left = [...stops];
  const out = [];
  let at = start;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i += 1) {
      if (roadKm(at, left[i], factor) < roadKm(at, left[best], factor)) best = i;
    }
    at = left.splice(best, 1)[0];
    out.push(at);
  }
  return out;
}

function tourKm(seq, start, factor) {
  let km = 0;
  let at = start;
  for (const stop of seq) {
    km += roadKm(at, stop, factor);
    at = stop;
  }
  return km + (seq.length ? roadKm(at, start, factor) : 0);
}

/** 2-opt over a round trip from the plant. */
export function twoOpt(seq, start, factor = DELIVERY_CONFIG.roadFactor) {
  let best = [...seq];
  let bestKm = tourKm(best, start, factor);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i += 1) {
      for (let k = i + 1; k < best.length; k += 1) {
        const candidate = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
        const km = tourKm(candidate, start, factor);
        if (km + 1e-9 < bestKm) {
          best = candidate;
          bestKm = km;
          improved = true;
        }
      }
    }
  }
  return best;
}

/** Suggested order for one truck: nearest neighbour from the plant, then 2-opt. */
export function optimizeOrder(stops, start = DELIVERY_CONFIG.plant, factor = DELIVERY_CONFIG.roadFactor) {
  const located = stops.filter(isLocated);
  const nn = nearestNeighbour(located, start, factor);
  return located.length < 3 ? nn : twoOpt(nn, start, factor);
}

/** Manual order (ids) first, in that order; new stops go to the end. */
export function applyOrder(stops, order = []) {
  const pos = new Map(order.map((id, i) => [id, i]));
  return [...stops].sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6));
}

export function moveItem(list, from, to) {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Truck load: ok below 85%, attention up to 100%, over above it. */
export function loadShare(kg, capacity) {
  if (!capacity || capacity <= 0) return { pct: null, level: "none" };
  const pct = Math.round((kg / capacity) * 100);
  return { pct, level: pct > 100 ? "over" : pct >= 85 ? "attention" : "ok" };
}

function hhmm(minutes) {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export const isLocated = (stop) => stop.lat != null && stop.lng != null && Number.isFinite(Number(stop.lat)) && Number.isFinite(Number(stop.lng));

/**
 * Arrival times and in-town km (first to last customer; the plant leg is shown apart).
 * A customer with no coordinates stays in the list (it still gets delivered) but cannot be placed on the
 * chain: it has no ETA and adds no km, and the next located stop is measured from the last located one.
 */
export function itinerary(stops, cfg = DELIVERY_CONFIG) {
  const [h, m] = cfg.start.split(":").map(Number);
  let clock = h * 60 + m;
  const rows = [];
  let townKm = 0;
  let driveMin = 0;
  let firstLegKm = 0;
  let firstLegMin = 0;
  let previous = null;
  let located = 0;
  stops.forEach((stop, i) => {
    if (!isLocated(stop)) {
      rows.push({ n: i + 1, stop, km: null, arrival: "", unlocated: true });
      return;
    }
    const km = roadKm(previous ?? cfg.plant, stop, cfg.roadFactor);
    const min = (km / cfg.speedKmh) * 60;
    if (!previous) {
      firstLegKm = km;
      firstLegMin = min;
    } else {
      townKm += km;
      driveMin += min;
    }
    clock += min;
    rows.push({ n: i + 1, stop, km: previous ? Math.round(km * 10) / 10 : null, arrival: hhmm(clock) });
    clock += cfg.minutesPerStop;
    previous = stop;
    located += 1;
  });
  return {
    rows,
    unlocated: rows.filter((r) => r.unlocated).length,
    townKm: Math.round(townKm * 10) / 10,
    townMin: Math.round(driveMin + located * cfg.minutesPerStop),
    firstLegKm: Math.round(firstLegKm),
    firstLegMin: Math.round(firstLegMin),
    end: located ? hhmm(clock - cfg.minutesPerStop) : cfg.start,
  };
}

/** Google Maps directions links, at most 10 points each (origin + 8 waypoints + destination). */
export function mapsLinks(stops, perLink = 10) {
  const pts = stops.filter(isLocated).map((s) => `${Number(s.lat).toFixed(6)},${Number(s.lng).toFixed(6)}`);
  const links = [];
  for (let i = 0; i < pts.length; i += perLink - 1) {
    const part = pts.slice(i, i + perLink);
    if (part.length === 1 && i > 0) break;
    const url = new URL("https://www.google.com/maps/dir/");
    url.searchParams.set("api", "1");
    url.searchParams.set("destination", part[part.length - 1]);
    if (part.length > 1) url.searchParams.set("waypoints", part.slice(0, -1).join("|"));
    url.searchParams.set("travelmode", "driving");
    links.push({ from: i + 1, to: i + part.length, url: url.toString() });
  }
  return links;
}

/** Which plan owns each stop: the first plan that ticked it keeps it (no double delivery). */
export function owners(plans, validIds) {
  const owner = new Map();
  plans.forEach((plan, i) => {
    for (const id of plan.stops) if (validIds.has(id) && !owner.has(id)) owner.set(id, i);
  });
  return owner;
}

// Shared route link. Production stores the route under an unguessable token behind a
// security-definer function; the static demo packs the same minimal payload into the URL.
function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code) {
  const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Only what a driver needs: names, address, coordinates, kg, volumes, ETA. No prices. */
export function encodeSharedRoute(route) {
  const slim = {
    d: route.date, t: route.truck, s: route.start, c: route.color,
    p: route.stops.map((s) => [s.name, s.address || "", s.city || "", isLocated(s) ? Number(Number(s.lat).toFixed(5)) : null, isLocated(s) ? Number(Number(s.lng).toFixed(5)) : null, Math.round(s.kg), Math.round(s.volumes || 0), s.arrival || ""]),
  };
  return toBase64Url(JSON.stringify(slim));
}

export function decodeSharedRoute(code) {
  try {
    const slim = JSON.parse(fromBase64Url(code));
    if (!slim || !Array.isArray(slim.p) || slim.p.length === 0 || slim.p.length > 80) return null;
    return {
      date: String(slim.d || ""), truck: String(slim.t || ""), start: String(slim.s || ""),
      color: /^#[0-9a-f]{6}$/i.test(slim.c || "") ? slim.c : "#2c5aa0",
      stops: slim.p.map(([name, address, city, lat, lng, kg, volumes, arrival], i) => ({
        n: i + 1, name: String(name), address: String(address), city: String(city),
        lat: lat == null ? null : Number(lat), lng: lng == null ? null : Number(lng),
        kg: Number(kg), volumes: Number(volumes), arrival: String(arrival),
      })).map((s) => (isLocated(s) ? s : { ...s, lat: null, lng: null })),
    };
  } catch {
    return null;
  }
}
