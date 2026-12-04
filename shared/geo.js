/** Check-in geometry. No map library: distances, rules and links only. */

export const CHECKIN_LIMIT_M = 150;
export const ACCURACY_SLACK_MAX_M = 100;

const hasPoint = (p) => p && p.lat != null && p.lng != null;

/** Distance in meters between two {lat, lng} points (haversine). Null if either is missing. */
export function distanceBetween(a, b) {
  if (!hasPoint(a) || !hasPoint(b)) return null;
  const R = 6371000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** "180 m" or "1.2 km" (pt uses a decimal comma). */
export function formatMeters(meters, lang = "en") {
  if (meters == null || !Number.isFinite(meters)) return null;
  if (Math.abs(meters) < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  const text = (km < 10 ? km.toFixed(1) : km.toFixed(0));
  return `${lang === "pt" ? text.replace(".", ",") : text} km`;
}

/**
 * Judge one point against the registered store: no_gps | no_store | near | far.
 * 150 m covers a big store with a car park and the usual error of the registered coordinate.
 * The accuracy the phone reported (capped at 100 m) is slack, so a weak signal is not accused.
 */
export function assessPoint(point, store, limit = CHECKIN_LIMIT_M) {
  if (!hasPoint(point)) return { state: "no_gps", meters: null, tolerance: null, imprecise: false };
  const accuracy = Number.isFinite(point.accuracyM) ? Math.max(0, point.accuracyM) : 0;
  const imprecise = accuracy > ACCURACY_SLACK_MAX_M;
  if (!hasPoint(store)) return { state: "no_store", meters: null, tolerance: null, imprecise };
  const meters = distanceBetween(point, store);
  const tolerance = limit + Math.min(accuracy, ACCURACY_SLACK_MAX_M);
  return { state: meters > tolerance ? "far" : "near", meters, tolerance, imprecise };
}

/** Arrival and departure of one visit. `alert` is true when either point is far from the store. */
export function assessVisit({ checkin, checkout, store }, limit = CHECKIN_LIMIT_M) {
  const arrival = assessPoint(checkin, store, limit);
  const departure = checkout ? assessPoint(checkout, store, limit) : null;
  return { arrival, departure, alert: arrival.state === "far" || departure?.state === "far" };
}

/** Move a point by meters north/east. Used for demo data. */
export function offsetPoint(point, northM, eastM) {
  const lat = point.lat + northM / 111320;
  const lng = point.lng + eastM / (111320 * Math.cos((point.lat * Math.PI) / 180));
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** Google Maps link for one point, or a walking route between two. */
export function googleMapsLink(point, destination) {
  if (!hasPoint(point)) return null;
  const pair = (p) => `${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}`;
  if (hasPoint(destination)) {
    return `https://www.google.com/maps/dir/?api=1&origin=${pair(point)}&destination=${pair(destination)}&travelmode=walking`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${pair(point)}`;
}

/**
 * Fit points into a width x height box (meters preserved on both axes), for the schematic map.
 * Returns a function from {lat, lng} to {x, y} plus the pixels-per-meter scale.
 */
export function fitPoints(points, width, height, pad = 36, minSpanM = 220) {
  const pts = points.filter(hasPoint);
  const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const lng0 = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
  const toM = (p) => ({
    x: (p.lng - lng0) * 111320 * Math.cos((lat0 * Math.PI) / 180),
    y: (p.lat - lat0) * 111320,
  });
  const ms = pts.map(toM);
  const spanX = Math.max(minSpanM, Math.max(...ms.map((m) => m.x)) - Math.min(...ms.map((m) => m.x)));
  const spanY = Math.max(minSpanM, Math.max(...ms.map((m) => m.y)) - Math.min(...ms.map((m) => m.y)));
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const cx = (Math.max(...ms.map((m) => m.x)) + Math.min(...ms.map((m) => m.x))) / 2;
  const cy = (Math.max(...ms.map((m) => m.y)) + Math.min(...ms.map((m) => m.y))) / 2;
  return {
    scale,
    project(p) {
      const m = toM(p);
      return { x: width / 2 + (m.x - cx) * scale, y: height / 2 - (m.y - cy) * scale };
    },
  };
}
