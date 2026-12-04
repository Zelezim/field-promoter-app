/**
 * Divergent shelf price: the promoter logs the price on the shelf (in reais) while counting stock.
 * There is no synced reference price list, so the "too high / too low" tag is manual; the automatic
 * suggestion below is ready for when a reference exists.
 */

export const PRICE_TAGS = ["too_high", "too_low"];

export const hasDivergentPrice = (item) => {
  if (item?.price == null || item.price === "") return false;
  return Number.isFinite(Number(item.price));
};

export function formatReais(value, lang = "en") {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "";
  return new Intl.NumberFormat(lang === "pt" ? "pt-BR" : "en-GB", { style: "currency", currency: "BRL" }).format(Number(value));
}

/** Digits only are cents: "1290" -> 12.90. An empty field is null. */
export function maskReais(typed, lang = "en") {
  const digits = String(typed ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (!digits) return { text: "", value: null };
  const value = Number(digits) / 100;
  return { text: formatReais(value, lang), value };
}

export const normalizeTag = (tag) => (PRICE_TAGS.includes(tag) ? tag : null);

export function normalizeNote(text, limit = 200) {
  const clean = String(text ?? "").trim();
  return clean ? clean.slice(0, limit) : null;
}

/** With a reference price, suggest the tag using a 10% band. Without one, null. */
export function suggestTag(price, reference, band = 0.1) {
  const value = Number(price);
  const ref = Number(reference);
  if (!Number.isFinite(value) || !Number.isFinite(ref) || ref <= 0) return null;
  if (value >= ref * (1 + band)) return "too_high";
  if (value <= ref * (1 - band)) return "too_low";
  return null;
}

/** Divergent-price rows for the manager tab: filter by promoter and period, newest first. */
export function priceRows(reports, { from, to, promoterId } = {}) {
  return reports
    .filter((r) => (!from || r.date >= from) && (!to || r.date <= to) && (!promoterId || r.promoterId === promoterId))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Counts by tag and by store for the tab header. */
export function priceSummary(rows) {
  const byTag = { too_high: 0, too_low: 0, untagged: 0 };
  const stores = new Set();
  for (const row of rows) {
    byTag[row.tag in byTag ? row.tag : "untagged"] += 1;
    stores.add(row.storeId);
  }
  return { total: rows.length, stores: stores.size, ...byTag };
}
