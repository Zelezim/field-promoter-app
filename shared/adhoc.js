/**
 * Ad-hoc visit: the promoter adds, to today's agenda, a store from their own portfolio
 * (the stores on their routes). It behaves like any planned stop for check-in and for the
 * manager's coverage, and the nightly job never cancels it.
 */

export const POSITIONS = ["first", "after", "last"];

const plain = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Portfolio search: every typed word must appear in name, city or address.
 * Stores already on today's agenda sort last and come back flagged `onAgenda`.
 */
export function searchPortfolio(stores, term, onAgenda = new Set(), limit = 60) {
  const words = plain(term).split(/\s+/).filter(Boolean);
  return stores
    .filter((store) => {
      const text = plain([store.name, store.city, store.address].filter(Boolean).join(" "));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => Number(onAgenda.has(a.id)) - Number(onAgenda.has(b.id)) || a.name.localeCompare(b.name, "pt-BR"))
    .slice(0, limit)
    .map((store) => ({ ...store, onAgenda: onAgenda.has(store.id) }));
}

/** The promoter's portfolio: stores on any of their routes. */
export function portfolioOf(routes, stores, promoterId) {
  const ids = new Set(routes.filter((route) => route.promoterId === promoterId).map((route) => route.storeId));
  return stores.filter((store) => ids.has(store.id));
}

/** Next sequence number among today's ad-hoc stops (only breaks ties between ad-hoc stops). */
export function nextAdhocOrder(stops) {
  return stops.filter((stop) => stop.adhoc).reduce((max, stop) => Math.max(max, Number(stop.order) || 0), 0) + 1;
}

/** The ad-hoc stop record. Throws a short message when the form is incomplete. */
export function adhocStop({ date, promoterId, store, shift, position, afterId, order, addedBy }) {
  if (shift !== "morning" && shift !== "afternoon") throw new Error("shift");
  if (!POSITIONS.includes(position)) throw new Error("position");
  if (position === "after" && !afterId) throw new Error("after");
  return {
    id: `${date}:${promoterId}:${store.id}`,
    date,
    promoterId,
    storeId: store.id,
    shift,
    order,
    frequency: "adhoc",
    adhoc: true,
    position,
    afterId: position === "after" ? afterId : null,
    addedBy,
    volumeCents: 0,
    daysSinceVisit: null,
    stockoutEvents14d: 0,
    lot: null,
    parts: { volume: 0, abc: 0, recency: 0, stockout: 0, keyAccount: 0, expiry: 0 },
    score: 0,
  };
}

/**
 * Agenda order inside one shift: planned stops keep their route order; ad-hoc stops go where asked.
 * "first" goes to the top (latest on top), "after" right behind the chosen stop, "last" at the end.
 * If the reference stop is gone, the ad-hoc stop goes to the end.
 */
export function orderShift(stops) {
  const route = stops.filter((s) => !s.adhoc).sort((a, b) => a.order - b.order);
  const adhoc = stops.filter((s) => s.adhoc).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const result = [...adhoc.filter((s) => s.position === "first").reverse(), ...route];
  for (const stop of adhoc.filter((s) => s.position === "after")) {
    const at = result.findIndex((other) => other.id === stop.afterId);
    if (at < 0) result.push(stop);
    else result.splice(at + 1, 0, stop);
  }
  result.push(...adhoc.filter((s) => s.position !== "first" && s.position !== "after"));
  return result;
}
