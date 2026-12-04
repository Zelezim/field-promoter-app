/**
 * Monthly billing per store, summed from invoice lines. Current month against the previous one and
 * the average of the last three closed months. Values are cents.
 */

const monthOf = (iso) => iso.slice(0, 7);

function shiftMonth(month, delta) {
  const [year, m] = month.split("-").map(Number);
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const lineCents = (line) => (Number.isInteger(line.revenueCents) ? line.revenueCents : line.qty * line.unitPriceCents);

/** Percent difference of a over b with one decimal. Null without a base. */
export function pctDiff(a, b) {
  if (a == null || b == null || !(b > 0)) return null;
  return Math.round(((a - b) / b) * 1000) / 10;
}

/** [{ storeId, current, lastMonth, avg3m, monthsWithData, diffVsAvg }] with `today` as the demo clock. */
export function billingByStore(invoices, today, filter = {}) {
  const current = monthOf(today);
  const last = shiftMonth(current, -1);
  const closed = [1, 2, 3].map((n) => shiftMonth(current, -n));
  const sums = new Map();
  for (const invoice of invoices) {
    if (invoice.date > today) continue;
    if (filter.storeIds && !filter.storeIds.has(invoice.storeId)) continue;
    const month = monthOf(invoice.date);
    const row = sums.get(invoice.storeId) ?? {};
    row[month] = (row[month] ?? 0) + invoice.lines.reduce((sum, line) => sum + lineCents(line), 0);
    sums.set(invoice.storeId, row);
  }
  return [...sums].map(([storeId, months]) => {
    const withData = closed.filter((m) => months[m] != null);
    const avg3m = withData.length ? Math.round(withData.reduce((s, m) => s + months[m], 0) / withData.length) : null;
    return {
      storeId,
      current: months[current] ?? 0,
      lastMonth: months[last] ?? 0,
      avg3m,
      monthsWithData: withData.length,
      diffVsAvg: pctDiff(months[last] ?? 0, avg3m),
    };
  }).sort((a, b) => b.lastMonth - a.lastMonth || b.current - a.current || a.storeId.localeCompare(b.storeId));
}

/** Totals over the rows. */
export function billingTotals(rows) {
  const sum = (key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0);
  const lastMonth = sum("lastMonth");
  const avg3m = rows.some((r) => r.avg3m != null) ? sum("avg3m") : null;
  return { stores: rows.length, current: sum("current"), lastMonth, avg3m, diffVsAvg: pctDiff(lastMonth, avg3m) };
}
