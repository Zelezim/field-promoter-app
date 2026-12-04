/**
 * By-weight products: typed in pieces, stored in kilograms.
 * The factor (kg per piece) is the catalog net weight. Without it the promoter types kg directly.
 * Counts saved before this rule were already in kg, so the field still reads them back.
 */

export const isKgUnit = (unit) => String(unit ?? "").trim().toUpperCase() === "KG";

/** Kg per piece when the product is sold by weight and the catalog has a factor > 0. */
export function pieceFactorKg(product) {
  if (!isKgUnit(product?.unit)) return null;
  const factor = Number(product?.netWeightKg);
  return Number.isFinite(factor) && factor > 0 ? factor : null;
}

export const roundKg = (kg) => Math.round(Number(kg) * 100) / 100;

export function piecesToKg(pieces, factor) {
  const n = Number(pieces);
  if (!Number.isFinite(n) || n < 0) return null;
  return roundKg(n * factor);
}

export function formatKg(kg, lang = "en") {
  return new Intl.NumberFormat(lang === "pt" ? "pt-BR" : "en-GB", { maximumFractionDigits: 2 }).format(kg);
}

/** Grey hint beside the field: "= 40 kg". */
export function kgHint(kg, lang = "en") {
  return `= ${formatKg(kg, lang)} kg`;
}

/** Field text from the stored kg: whole pieces when the division is exact, else up to 2 decimals. */
export function kgToPieceText(kg, factor, lang = "en") {
  if (kg == null || kg === "" || !Number.isFinite(Number(kg)) || !factor) return "";
  const pieces = Number(kg) / factor;
  const whole = Math.round(pieces);
  if (Math.abs(pieces - whole) < 0.0005) return String(whole);
  return formatKg(roundKg(pieces), lang);
}

export function parseQuantity(text) {
  const normalized = String(text ?? "").trim().replace(",", ".");
  if (normalized === "" || normalized === ".") return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** What goes to storage: kg when there is a factor, the typed number otherwise. */
export function quantityToStore(typed, factor) {
  const n = parseQuantity(typed);
  if (n == null) return null;
  return factor ? piecesToKg(n, factor) : n;
}

/** Text shown in the input for a stored quantity. */
export function quantityText(qty, factor, lang = "en") {
  if (qty == null || !Number.isFinite(Number(qty))) return "";
  if (factor) return kgToPieceText(qty, factor, lang);
  return String(qty);
}

/** Input filter: up to 2 decimals for both; pieces and kg accept a comma or a dot. */
export function acceptsTyped(typed) {
  return /^\d*([.,]\d{0,2})?$/.test(String(typed ?? ""));
}
