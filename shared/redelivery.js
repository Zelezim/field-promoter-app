/**
 * Re-delivery: an order that left, was not delivered, came back, and goes out again. It already has an
 * authorized invoice, so the normal open-orders rule (no invoice) no longer brings it. The manager types the
 * number; the nightly job fetches it from the ERP even with an invoice (never a deleted one).
 */

export const REDELIVERY_DAYS = 7;
export const MAX_PER_BATCH = 50;

/** Split "36340, 36341 36342" into numbers. Keeps order, drops repeats; reports what it could not read. */
export function parseOrderNumbers(text) {
  const parts = String(text ?? "").split(/[\s,;]+/).filter(Boolean);
  const numbers = [];
  const invalid = [];
  for (const part of parts) {
    if (/^\d{1,12}$/.test(part) && Number(part) > 0) {
      const n = String(Number(part));
      if (!numbers.includes(n)) numbers.push(n);
    } else invalid.push(part);
  }
  return { numbers, invalid, tooMany: numbers.length > MAX_PER_BATCH };
}

/** The record for a typed number. `now` is an ISO string. */
export function newRedelivery(orderId, now, userId = null) {
  const created = new Date(now);
  return {
    id: `rd-${orderId}-${created.getTime()}`,
    orderId: String(orderId),
    createdAt: created.toISOString(),
    expiresAt: new Date(created.getTime() + REDELIVERY_DAYS * 86400000).toISOString(),
    createdBy: userId,
    status: "pending",
    message: null,
    initialLoad: null,
    removedAt: null,
    closedAt: null,
    endReason: null,
  };
}

export const isActiveRedelivery = (row) => !row.removedAt && !row.closedAt;

/**
 * Apply the end rule. `seen` maps an order id to what the ERP says: { loadId, loadDeparted }.
 * An order the ERP does not know is flagged, not dropped silently. Returns the ids that stay on the list
 * and the changes to save, exactly like the Python job.
 */
export function evaluateRedeliveries(active, seen, today, now = new Date()) {
  const keep = new Set();
  const changes = [];
  const iso = now.toISOString();
  for (const row of active) {
    const found = seen[row.orderId];
    if (!found) {
      changes.push({ id: row.id, status: "not_found", message: "not_found", checkedAt: iso });
      continue;
    }
    if (new Date(row.expiresAt) <= now) {
      changes.push({ id: row.id, status: "closed", closedAt: iso, endReason: "expired" });
      continue;
    }
    if (row.initialLoad == null) {
      keep.add(row.orderId);
      changes.push({ id: row.id, status: "active", initialLoad: Number(found.loadId || 0), checkedAt: iso });
      continue;
    }
    const entered = row.createdAt.slice(0, 10);
    const newLoad = found.loadId != null && Number(found.loadId) !== Number(row.initialLoad);
    if (newLoad && found.loadDeparted && entered <= found.loadDeparted && found.loadDeparted < today) {
      changes.push({ id: row.id, status: "closed", closedAt: iso, endReason: `left on load ${found.loadId}` });
      continue;
    }
    keep.add(row.orderId);
  }
  return { keep, changes };
}
