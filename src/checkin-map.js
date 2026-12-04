// Check-in map: arrival, departure and the registered store, drawn as a schematic SVG (meters to scale).
// No tiles and no network, so it works offline and in the static demo. Production can swap the SVG for a tile map.
import { ACCURACY_SLACK_MAX_M, assessVisit, CHECKIN_LIMIT_M, fitPoints, formatMeters, googleMapsLink } from "../shared/geo.js";
import { clockTime } from "../shared/visits.js";
import { esc } from "./format.js";
import { t } from "./i18n.js";
import { L } from "./text.js";

const W = 640;
const H = 380;

function pointText(lang, label, time, point, assessment) {
  if (!point) return `<b>${esc(label)}</b> · ${esc(L(lang, "sem GPS", "no GPS"))}`;
  const distance = assessment?.meters != null ? formatMeters(assessment.meters, lang) : null;
  const far = assessment?.state === "far";
  return `<b>${esc(label)}</b> · ${esc(time)}${distance ? ` · ${far ? "⚠ " : ""}${esc(L(lang, `a ${distance} da loja`, `${distance} from the store`))}` : ""}${point.accuracyM != null ? ` · ±${Math.round(point.accuracyM)} m` : ""}`;
}

export function mapSvg({ store, checkin, checkout }, far) {
  const pts = [store, checkin, checkout].filter(Boolean);
  const fit = fitPoints([...pts, ...(store ? [{ lat: store.lat + CHECKIN_LIMIT_M / 111320, lng: store.lng }, { lat: store.lat - CHECKIN_LIMIT_M / 111320, lng: store.lng }] : [])], W, H, 44);
  const at = (p) => fit.project(p);
  const radius = (m) => Math.max(3, m * fit.scale);
  const tone = far ? "far" : "near";
  const parts = [];
  for (let x = 0; x <= W; x += 80) parts.push(`<line class="m-grid" x1="${x}" y1="0" x2="${x}" y2="${H}"/>`);
  for (let y = 0; y <= H; y += 80) parts.push(`<line class="m-grid" x1="0" y1="${y}" x2="${W}" y2="${y}"/>`);
  if (store) {
    const s = at(store);
    parts.push(`<circle class="m-limit" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${radius(CHECKIN_LIMIT_M).toFixed(1)}"/>`);
    parts.push(`<text class="m-note" x="${(s.x + radius(CHECKIN_LIMIT_M) * 0.72).toFixed(1)}" y="${(s.y - radius(CHECKIN_LIMIT_M) * 0.74).toFixed(1)}">${CHECKIN_LIMIT_M} m</text>`);
  }
  for (const [key, point] of [["in", checkin], ["out", checkout]]) {
    if (!point || !store) continue;
    const a = at(point);
    const s = at(store);
    parts.push(`<line class="m-link ${tone}" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${s.x.toFixed(1)}" y2="${s.y.toFixed(1)}"/>`);
    if (Number.isFinite(point.accuracyM)) parts.push(`<circle class="m-accuracy ${key}" cx="${a.x.toFixed(1)}" cy="${a.y.toFixed(1)}" r="${radius(Math.min(point.accuracyM, ACCURACY_SLACK_MAX_M * 3)).toFixed(1)}"/>`);
  }
  if (store) {
    const s = at(store);
    parts.push(`<g class="m-store" transform="translate(${s.x.toFixed(1)} ${s.y.toFixed(1)})"><path d="M0 0 L-9 -17 A10 10 0 1 1 9 -17 Z"/><circle cy="-22" r="3.6"/></g>`);
  }
  for (const [key, point, label] of [["in", checkin, "A"], ["out", checkout, "S"]]) {
    if (!point) continue;
    const a = at(point);
    parts.push(`<g class="m-dot ${key}" transform="translate(${a.x.toFixed(1)} ${a.y.toFixed(1)})"><circle r="10"/><text y="4" text-anchor="middle">${label}</text></g>`);
  }
  // scale bar: 100 m, or 500 m when the points are far apart
  const bar = fit.scale * 100 < 40 ? 500 : 100;
  parts.push(`<g class="m-scale" transform="translate(24 ${H - 22})"><line x1="0" y1="0" x2="${(bar * fit.scale).toFixed(1)}" y2="0"/><text x="0" y="-6">${bar} m</text></g>`);
  return `<svg class="checkin-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Check-in map">${parts.join("")}</svg>`;
}

export function renderMapDialog(state, model) {
  const stopId = state.ui.mapStopId;
  if (!stopId) return "";
  const visit = state.visits.find((v) => v.stopId === stopId);
  if (!visit) return "";
  const lang = state.lang;
  const store = model.storesById[visit.storeId];
  const promoter = model.peopleById[visit.promoterId];
  const geo = assessVisit({ checkin: visit.checkin, checkout: visit.checkoutAt ? visit.checkout : undefined, store });
  const hasSvg = visit.checkin || visit.checkout;
  const linkIn = googleMapsLink(visit.checkin, store);
  const linkOut = googleMapsLink(visit.checkout, store);
  return `
    <div class="overlay" data-action="map-close">
      <div class="dialog map-dialog" role="dialog" aria-modal="true" aria-labelledby="map-title" data-action="noop" data-testid="map-dialog">
        <header>
          <div><p class="kicker">${esc(promoter?.name || "")} · ${esc(visit.status === "completed" ? L(lang, "Concluída", "Completed") : L(lang, "Em andamento", "In progress"))}</p><h3 id="map-title">${esc(store.name)}</h3></div>
          <button type="button" class="ghost" data-action="map-close">${esc(t(lang, "close"))}</button>
        </header>
        ${geo.alert ? `<p class="geo-alert" data-testid="geo-alert">⚠ ${esc(L(lang, `Ponto batido a mais de ${CHECKIN_LIMIT_M} m da loja cadastrada (já descontada a precisão do GPS). Vale conferir com o promotor; a coordenada da loja também pode estar errada.`, `Point recorded more than ${CHECKIN_LIMIT_M} m from the registered store (GPS accuracy already discounted). Worth checking with the promoter; the store's coordinate may also be wrong.`))}</p>` : ""}
        <ul class="map-points">
          <li><i class="m-key in"></i>${pointText(lang, L(lang, "Chegada", "Arrival"), clockTime(visit.checkinAt), visit.checkin, geo.arrival)}</li>
          ${visit.checkoutAt ? `<li><i class="m-key out"></i>${pointText(lang, L(lang, "Saída", "Departure"), clockTime(visit.checkoutAt), visit.checkout, geo.departure)}</li>` : ""}
          <li><i class="m-key store"></i><b>${esc(L(lang, "Loja", "Store"))}</b> · ${esc(store.address)}, ${esc(store.city)}</li>
        </ul>
        ${hasSvg ? mapSvg({ store, checkin: visit.checkin, checkout: visit.checkoutAt ? visit.checkout : null }, geo.alert) : `<p class="note warn">${esc(L(lang, "Esta visita foi registrada sem localização.", "This visit was recorded without a location."))}</p>`}
        <p class="links-map">${esc(L(lang, "Abrir no Google Maps:", "Open in Google Maps:"))}
          ${linkIn ? `<a href="${esc(linkIn)}" target="_blank" rel="noreferrer">${esc(L(lang, "chegada → loja", "arrival → store"))}</a>` : ""}
          ${linkOut ? `<a href="${esc(linkOut)}" target="_blank" rel="noreferrer">${esc(L(lang, "saída → loja", "departure → store"))}</a>` : ""}
          <a href="${esc(googleMapsLink(store))}" target="_blank" rel="noreferrer">${esc(L(lang, "loja", "store"))}</a>
        </p>
      </div>
    </div>`;
}
