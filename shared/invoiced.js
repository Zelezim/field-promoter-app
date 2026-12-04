/**
 * Stock-out picker: only products invoiced to the store in the last 90 days.
 * The catalog stays the source of names and units; invoices only decide who shows up and the order.
 */

import { addDays } from "./dates.js";

/** Map sku -> { lastSale, invoices } for one store, from invoice headers with lines. */
export function invoicedSkus(invoices, storeId, today, days = 90) {
  const start = addDays(today, -Math.max(days, 1));
  const map = new Map();
  for (const invoice of invoices) {
    if (invoice.storeId !== storeId || invoice.date < start || invoice.date > today) continue;
    for (const line of invoice.lines) {
      const row = map.get(line.sku) ?? { lastSale: invoice.date, invoices: new Set() };
      if (invoice.date > row.lastSale) row.lastSale = invoice.date;
      row.invoices.add(invoice.id);
      map.set(line.sku, row);
    }
  }
  return new Map([...map].map(([sku, row]) => [sku, { lastSale: row.lastSale, invoices: row.invoices.size }]));
}

/** Catalog products that were invoiced, newest sale first (ties by name). */
export function onlyInvoiced(catalog, invoiced) {
  return catalog
    .filter((product) => invoiced.has(product.sku))
    .sort((a, b) => invoiced.get(b.sku).lastSale.localeCompare(invoiced.get(a.sku).lastSale) || a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * Which list the picker shows.
 *  - invoiced null: not loaded (error, migration not applied yet) -> whole catalog, no notice.
 *  - nothing invoiced: store without history -> whole catalog, with a notice.
 *  - history: invoiced only, with "Show all products" to open the rest.
 */
export function pickerMode(catalog, invoiced, showAll) {
  if (!invoiced) return { mode: "all", noHistory: false, canToggle: false };
  const total = onlyInvoiced(catalog, invoiced).length;
  if (total === 0) return { mode: "all", noHistory: true, canToggle: false };
  return { mode: showAll ? "all" : "invoiced", noHistory: false, canToggle: true, total };
}

/** Day and month for the "last invoiced" label: 2026-11-18 -> 18/11 (pt) or 18 Nov (en). */
export function dayMonth(iso, lang = "pt") {
  const text = String(iso ?? "");
  if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return "";
  if (lang === "pt") return `${text.slice(8, 10)}/${text.slice(5, 7)}`;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(text.slice(8, 10))} ${months[Number(text.slice(5, 7)) - 1]}`;
}
