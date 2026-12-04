// Delivery planner (route manager, desktop): two or more truck routes side by side.
import {
  applyOrder, buildStops, decodeSharedRoute, defaultPeriod, DELIVERY_CONFIG, encodeSharedRoute, filterByPeriod,
  isLocated, isOldPending, itinerary, loadShare, mapsLinks, moveItem, optimizeOrder, owners, referenceDate,
} from "../shared/delivery.js";
import { deliveryStores, demoOrders, redeliveryPool, TRUCKS } from "../shared/delivery-demo.js";
import { evaluateRedeliveries, isActiveRedelivery, newRedelivery, parseOrderNumbers } from "../shared/redelivery.js";
import { esc, formatDay } from "./format.js";

const L = (lang, pt, en) => (lang === "pt" ? pt : en);
const MAX_PLANS = 6;
const PLAN_COLORS = ["#2c5aa0", "#b5562b", "#6b4fa0", "#1f7a6b", "#a03a6b", "#7a6b1f"];
const LEVEL_COLORS = { ok: "#1f6b4a", attention: "#c58a1c", over: "#a33b2b", none: "#9a9284" };

const emptyPlan = () => ({ truck: null, stops: [], order: [] });

export function deliveryState(state) {
  state.delivery ||= {};
  const d = state.delivery;
  if (!Array.isArray(d.plans) || !d.plans.length) d.plans = [emptyPlan(), emptyPlan()];
  d.period ??= null;
  return d;
}

function kgText(kg, lang) {
  return kg >= 1000
    ? `${(kg / 1000).toLocaleString(lang === "pt" ? "pt-BR" : "en-GB", { maximumFractionDigits: 1 })} t`
    : `${Math.round(kg)} kg`;
}

function minutesText(min) {
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
}

/** Everything the screen needs, recomputed on each draw (cheap: tens of stops). */
export function deliveryView(state, model) {
  const d = deliveryState(state);
  const today = model.fixture.demoToday;
  const period = d.period || defaultPeriod(today);
  const redeliveries = state.redeliveries || [];
  const pool = redeliveryPool(model.fixture);
  const extra = redeliveries.filter((r) => isActiveRedelivery(r) && r.status === "active" && pool[r.orderId]).map((r) => ({ ...pool[r.orderId].order, redelivery: true }));
  const orders = [...demoOrders(model.fixture), ...extra];
  const stores = deliveryStores(model.fixture);
  const inPeriod = filterByPeriod(orders, period);
  const stops = buildStops(inPeriod, stores, today);
  const ids = new Set(stops.map((s) => s.id));
  const owner = owners(d.plans, ids);
  const plans = d.plans.map((plan, i) => {
    const truck = TRUCKS.find((t) => t.id === plan.truck) || null;
    const mine = stops.filter((s) => owner.get(s.id) === i);
    const ordered = applyOrder(mine, plan.order);
    const kg = mine.reduce((sum, s) => sum + s.kg, 0);
    const it = itinerary(ordered);
    return {
      i, plan, truck, ordered, kg, it, load: loadShare(kg, truck?.capacityKg),
      color: truck?.color || PLAN_COLORS[i % PLAN_COLORS.length], name: `${L(state.lang, "Rota", "Route")} ${i + 1}`,
    };
  });
  const unassigned = stops.filter((s) => !owner.has(s.id));
  return { d, today, period, isDefault: !d.period, redeliveries, orders, inPeriod, stops, owner, plans, unassigned, stores };
}

export function renderDelivery(state, model) {
  const lang = state.lang;
  const v = deliveryView(state, model);
  const old = v.inPeriod.filter((o) => isOldPending(o, v.today)).length;
  const byOrderDate = v.inPeriod.filter((o) => referenceDate(o).source === "order").length;
  const outside = v.orders.length - v.inPeriod.length;
  const kgAll = v.inPeriod.reduce((s, o) => s + o.kg, 0);
  return `
    <section class="delivery" data-testid="delivery">
      <header class="delivery-head">
        <div>
          <p class="kicker">${esc(L(lang, "Entrega", "Delivery"))}</p>
          <h1>${esc(L(lang, "Montar rotas de entrega", "Build delivery routes"))}</h1>
          <p class="muted">${esc(L(lang, "Pedidos em aberto (sem nota autorizada, fora de carga que já saiu). Monte duas ou mais rotas lado a lado e compare.", "Open orders (no authorized invoice, not on a load that left). Build two or more routes side by side and compare."))}</p>
        </div>
      </header>
      <div class="delivery-summary-row">
        <div class="card compare">
          <table class="compare-table">
            <thead><tr><th></th><th>${esc(L(lang, "caminhão", "truck"))}</th><th>${esc(L(lang, "clientes", "customers"))}</th><th>kg</th><th>${esc(L(lang, "carga", "load"))}</th><th>km</th><th>${esc(L(lang, "tempo", "time"))}</th></tr></thead>
            <tbody>
              ${v.plans.map((p) => `
                <tr>
                  <td><i class="dot" style="background:${p.color}"></i><b>${esc(p.name)}</b></td>
                  <td>${p.truck ? esc(p.truck.label) : `<span class="warn">${esc(L(lang, "escolher", "pick one"))}</span>`}</td>
                  <td>${p.ordered.length}</td>
                  <td>${esc(kgText(p.kg, lang))}</td>
                  <td class="lvl-${p.load.level}">${p.load.pct == null ? "—" : `${p.load.pct}%`}</td>
                  <td>${p.ordered.length ? `${String(p.it.townKm).replace(".", lang === "pt" ? "," : ".")} km` : "—"}</td>
                  <td>${p.ordered.length ? minutesText(p.it.townMin) : "—"}</td>
                </tr>`).join("")}
              <tr class="rest"><td><b>${esc(L(lang, "Sem rota", "Unassigned"))}</b></td><td></td><td>${v.unassigned.length}</td><td>${esc(kgText(v.unassigned.reduce((s, x) => s + x.kg, 0), lang))}</td><td colspan="3">${esc(v.unassigned.length ? L(lang, "clientes ainda sem rota", "customers without a route yet") : L(lang, "todos têm rota", "all customers have a route"))}</td></tr>
            </tbody>
          </table>
          <div class="compare-actions">
            <button type="button" class="ghost-btn" data-action="dl-add" ${v.plans.length >= MAX_PLANS ? "disabled" : ""}>+ ${esc(L(lang, "adicionar rota", "add route"))}</button>
            <span class="muted small">${esc(L(lang, "km e tempo dentro da cidade (do 1º ao último cliente).", "km and time in town (first to last customer)."))}</span>
          </div>
        </div>
        <div class="card period">
          <div class="period-line">
            <strong>${esc(L(lang, "Período", "Period"))}</strong>
            <label>${esc(L(lang, "de", "from"))} <input type="date" data-action="dl-from" value="${v.period.from}" max="${v.period.to}"></label>
            <label>${esc(L(lang, "até", "to"))} <input type="date" data-action="dl-to" value="${v.period.to}" min="${v.period.from}"></label>
            ${v.isDefault ? "" : `<button type="button" class="text-btn" data-action="dl-period-reset">${esc(L(lang, "padrão", "default"))}</button>`}
          </div>
          <p class="small"><b>${v.inPeriod.length}</b> ${esc(L(lang, "pedido(s) em aberto", "open order(s)"))} · <b>${esc(kgText(kgAll, lang))}</b>${old ? ` · <span class="tag-old">${old} ${esc(L(lang, "antigo(s)", "old"))}</span>` : ""}${outside ? ` · <span class="muted">${outside} ${esc(L(lang, "fora do período", "outside the period"))}</span>` : ""}</p>
          <p class="muted tiny">${esc(L(lang, "Data: saída do pedido ou da carga; sem saída, a data do pedido", "Date: order or load departure; without one, the order date"))}${byOrderDate ? ` · ${byOrderDate} ${esc(L(lang, "pela data do pedido", "by order date"))}` : ""}.</p>
        </div>
      </div>
      ${redeliveryBox(state, v)}
      ${v.stops.length ? "" : `<p class="card muted">${esc(L(lang, "Nenhum pedido em aberto neste período.", "No open orders in this period."))}</p>`}
      <div class="plans" style="grid-template-columns: repeat(${v.plans.length}, minmax(400px, 1fr))">
        ${v.plans.map((p) => planColumn(state, v, p)).join("")}
      </div>
    </section>`;
}

const REDELIVERY_STATUS = {
  pending: ["aguardando a carga da noite", "waiting for the nightly load"],
  active: ["na lista", "on the list"],
  not_found: ["número não encontrado no ERP", "number not found in the ERP"],
  closed: ["encerrada", "closed"],
};

/** Re-delivery: an order that came back goes out again. The manager types the number; the nightly job brings it. */
function redeliveryBox(state, v) {
  const lang = state.lang;
  const rows = v.redeliveries.filter((r) => !r.removedAt);
  return `
    <section class="card redelivery-box" data-testid="redelivery">
      <h3>${esc(L(lang, "Reentregas", "Re-deliveries"))}</h3>
      <p class="muted small">${esc(L(lang, "Pedido que saiu, não foi entregue, voltou e vai sair de novo. Ele já tem nota autorizada, por isso a regra normal de pedidos em aberto não o traz. Digite os números (separados por vírgula ou espaço). Sai da lista em 7 dias ou ao sair em uma carga nova.", "An order that left, was not delivered, came back and goes out again. It already has an authorized invoice, so the normal open-orders rule does not bring it. Type the numbers (comma or space separated). It leaves the list after 7 days or when it goes out on a new load."))}</p>
      <textarea data-redelivery-input aria-label="${esc(L(lang, "Números dos pedidos", "Order numbers"))}" placeholder="48301, 48302"></textarea>
      <div class="row-actions"><button type="button" class="primary-btn" data-action="dl-redelivery-add" data-testid="redelivery-add">${esc(L(lang, "Adicionar reentregas", "Add re-deliveries"))}</button></div>
      ${state.ui.redeliveryNote ? `<p class="note warn">${esc(state.ui.redeliveryNote)}</p>` : ""}
      ${rows.length ? `<ul class="redelivery-list">${rows.map((r) => `<li><span><b>PV-${esc(r.orderId)}</b> · <span class="muted">${esc(REDELIVERY_STATUS[r.status]?.[lang === "pt" ? 0 : 1] || r.status)}${r.endReason ? ` (${esc(r.endReason)})` : ""}</span></span><button type="button" class="text-btn" data-action="dl-redelivery-remove" data-id="${esc(r.id)}">${esc(L(lang, "remover", "remove"))}</button></li>`).join("")}</ul>` : ""}
    </section>`;
}

function planColumn(state, v, p) {
  const lang = state.lang;
  const usedElsewhere = new Map();
  v.plans.forEach((q) => { if (q.i !== p.i && q.plan.truck) usedElsewhere.set(q.plan.truck, q.name); });
  const free = v.stops.filter((s) => !v.owner.has(s.id) || v.owner.get(s.id) === p.i);
  const sectors = new Map();
  for (const s of v.stops) sectors.set(s.sector, [...(sectors.get(s.sector) || []), s]);
  const link = state.ui.deliveryLinks?.[p.i];
  return `
    <article class="plan" style="--plan:${p.color}" data-testid="plan-${p.i}">
      <div class="card">
        <div class="plan-head">
          <h2 style="color:${p.color}">${esc(p.name)}</h2>
          ${v.plans.length > 1 ? `<button type="button" class="text-btn" data-action="dl-remove" data-plan="${p.i}">${esc(L(lang, "remover", "remove"))}</button>` : ""}
        </div>
        <div class="truck-chips">
          ${TRUCKS.map((t) => `<button type="button" class="chip ${p.plan.truck === t.id ? "is-active" : ""}" data-action="dl-truck" data-plan="${p.i}" data-truck="${t.id}"><i class="dot" style="background:${t.color}"></i>${esc(t.label)} <small>${esc(kgText(t.capacityKg, lang))}${usedElsewhere.has(t.id) ? ` · ${esc(usedElsewhere.get(t.id))}` : ""}</small></button>`).join("")}
        </div>
        <div class="load-bar"><span style="width:${Math.min(100, p.load.pct ?? 0)}%;background:${LEVEL_COLORS[p.load.level]}"></span></div>
        <p class="small"><b>${esc(kgText(p.kg, lang))}</b>${p.truck ? ` ${esc(L(lang, "de", "of"))} ${esc(kgText(p.truck.capacityKg, lang))} · <b class="lvl-${p.load.level}">${p.load.pct}%</b>${p.load.level === "over" ? ` · ${esc(L(lang, "passou da capacidade", "over capacity"))}` : p.load.level === "attention" ? ` · ${esc(L(lang, "perto do limite", "near the limit"))}` : ""}` : ` · <span class="warn">${esc(L(lang, "escolha o caminhão", "pick a truck"))}</span>`} <span class="muted">· ${p.ordered.length} ${esc(L(lang, "clientes", "customers"))} · ${free.length - p.ordered.length} ${esc(L(lang, "livres", "free"))}</span></p>
      </div>
      <div class="card">
        <div class="plan-head">
          <h3>${esc(L(lang, "Clientes", "Customers"))}</h3>
          <span>
            <button type="button" class="text-btn" data-action="dl-all" data-plan="${p.i}">${esc(L(lang, "todos os livres", "all free"))}</button>
            <button type="button" class="text-btn" data-action="dl-none" data-plan="${p.i}">${esc(L(lang, "nenhum", "none"))}</button>
          </span>
        </div>
        <table class="pick-table">
          ${[...sectors.entries()].map(([sector, list]) => {
            const mineN = list.filter((s) => v.owner.get(s.id) === p.i).length;
            const freeN = list.filter((s) => !v.owner.has(s.id) || v.owner.get(s.id) === p.i).length;
            return `
              <tr class="sector"><td><input type="checkbox" data-action="dl-sector" data-plan="${p.i}" data-sector="${esc(sector)}" ${freeN && mineN === freeN ? "checked" : ""} ${freeN ? "" : "disabled"} aria-label="${esc(sector)}"></td><td colspan="3">${esc(sector)}</td><td>${mineN}/${freeN}</td></tr>
              ${list.map((s) => {
                const o = v.owner.get(s.id);
                const taken = o != null && o !== p.i;
                const open = state.ui.deliveryOpen === `${p.i}:${s.id}`;
                return `
                  <tr class="${taken ? "taken" : o === p.i ? "" : "off"}">
                    <td><input type="checkbox" data-action="dl-stop" data-plan="${p.i}" data-id="${s.id}" ${o === p.i ? "checked" : ""} ${taken ? "disabled" : ""} aria-label="${esc(s.name)}"></td>
                    <td><button type="button" class="plus" data-action="dl-open" data-key="${p.i}:${s.id}" aria-expanded="${open}">${open ? "−" : "+"}</button></td>
                    <td>${esc(s.name)}${s.old ? ` <span class="tag-old">${esc(L(lang, "antigo", "old"))}</span>` : ""}${taken ? ` <span class="tag-route" style="background:${v.plans[o].color}">${esc(v.plans[o].name)}</span>` : ""}</td>
                    <td class="muted">${esc(s.city)}</td>
                    <td>${Math.round(s.kg)} kg</td>
                  </tr>
                  ${open ? `<tr class="details"><td colspan="5">${orderDetails(lang, v, s)}</td></tr>` : ""}`;
              }).join("")}`;
          }).join("")}
        </table>
      </div>
      ${p.ordered.length ? `
      <div class="card">
        <div class="plan-head">
          <h3>${esc(L(lang, "Ordem de entrega", "Delivery order"))}</h3>
          <button type="button" class="text-btn strong" data-action="dl-optimize" data-plan="${p.i}">${esc(L(lang, "Otimizar ordem", "Optimize order"))}</button>
        </div>
        <p class="muted tiny">${esc(L(lang, "Arraste a linha ou use as setas. O mapa e os horários seguem esta ordem.", "Drag a row or use the arrows. The map and times follow this order."))}</p>
        <ol class="order-list" data-plan="${p.i}">
          ${p.ordered.map((s, k) => `
            <li draggable="true" data-plan="${p.i}" data-index="${k}">
              <span class="grip" aria-hidden="true">⠿</span>
              <span class="num" style="background:${p.color}">${k + 1}</span>
              <span class="who">${esc(s.name)}<small>${esc(s.city)}</small></span>
              <span class="kg">${Math.round(s.kg)}</span>
              <span class="when">${p.it.rows[k]?.unlocated ? `<i class="chip chip-alert" title="${esc(L(lang, "Sem coordenadas: fica na lista, mas sem horário nem km", "No coordinates: stays on the list, with no ETA or km"))}">${esc(L(lang, "sem local", "no location"))}</i>` : esc(p.it.rows[k]?.arrival || "")}</span>
              <button type="button" data-action="dl-move" data-plan="${p.i}" data-from="${k}" data-to="${k - 1}" ${k === 0 ? "disabled" : ""} aria-label="${esc(L(lang, "Subir", "Up"))}">▲</button>
              <button type="button" data-action="dl-move" data-plan="${p.i}" data-from="${k}" data-to="${k + 1}" ${k === p.ordered.length - 1 ? "disabled" : ""} aria-label="${esc(L(lang, "Descer", "Down"))}">▼</button>
            </li>`).join("")}
        </ol>
      </div>
      <div class="card">
        ${routeMap(p.ordered, p.color)}
        <p class="small"><b>${p.ordered.length}</b> ${esc(L(lang, "entregas", "stops"))} · <b>${String(p.it.townKm).replace(".", lang === "pt" ? "," : ".")} km</b> ${esc(L(lang, "do 1º ao último cliente", "first to last customer"))} · ~${minutesText(p.it.townMin)} · ${esc(L(lang, "termina", "ends"))} ~${p.it.end}</p>
        ${p.it.unlocated ? `<p class="unlocated" data-testid="unlocated">${esc(L(lang, `${p.it.unlocated} cliente(s) sem coordenadas: entram na entrega, mas ficam fora do mapa, do km e dos horários. Cadastre o local para incluí-los.`, `${p.it.unlocated} customer(s) have no coordinates: they are delivered, but stay out of the map, km and times. Add a location to include them.`))}</p>` : ""}
        <p class="muted tiny">${esc(L(lang, `Saída ${DELIVERY_CONFIG.start} da fábrica (ida ~${p.it.firstLegKm} km, fora do mapa). Linha reta × ${DELIVERY_CONFIG.roadFactor}, ${DELIVERY_CONFIG.speedKmh} km/h, ${DELIVERY_CONFIG.minutesPerStop} min por entrega.`, `Leaves the plant at ${DELIVERY_CONFIG.start} (first leg ~${p.it.firstLegKm} km, off the map). Straight line × ${DELIVERY_CONFIG.roadFactor}, ${DELIVERY_CONFIG.speedKmh} km/h, ${DELIVERY_CONFIG.minutesPerStop} min per stop.`))}</p>
        <div class="plan-actions">
          <button type="button" class="primary-btn" data-action="dl-share" data-plan="${p.i}">${esc(L(lang, "Compartilhar rota", "Share route"))}</button>
          <button type="button" class="ghost-btn" data-action="dl-pdf" data-plan="${p.i}">${esc(L(lang, "Baixar PDF", "Download PDF"))}</button>
        </div>
        ${link ? `<p class="tiny share-link"><a href="${esc(link)}" target="_blank" rel="noreferrer">${esc(link)}</a> · ${esc(L(lang, "só leitura, sem preços", "read-only, no prices"))}</p>` : ""}
      </div>` : ""}
    </article>`;
}

function orderDetails(lang, v, stop) {
  const orders = v.inPeriod.filter((o) => stop.orderIds.includes(o.id));
  return `<div class="order-details">${orders.map((o) => {
    const ref = referenceDate(o);
    return `
      <div class="order-block">
        <p><b>${esc(L(lang, "Pedido", "Order"))} ${esc(o.id)}</b>${o.redelivery ? ` <i class="chip chip-info">${esc(L(lang, "reentrega", "re-delivery"))}</i>` : ""} · status ${esc(o.status)} · ${esc(ref.source === "departure" ? L(lang, "saída", "departure") : L(lang, "pedido", "placed"))} ${esc(formatDay(ref.date, lang))}${isOldPending(o, v.today) ? ` · <span class="tag-old">${esc(L(lang, "antigo", "old"))}</span>` : ""}</p>
        <p class="muted">${esc(stop.sector)} · ${o.kg} kg · ${o.volumes} vol. · ${o.items.length} ${esc(L(lang, "itens", "items"))}</p>
        <ul>${o.items.map((it) => `<li><span>${esc(lang === "pt" ? it.name : it.nameEn)}</span><span>${it.qty} un</span><span>${it.kg} kg</span></li>`).join("")}</ul>
      </div>`;
  }).join("")}<p class="muted">${esc(stop.address)} · ${esc(stop.city)}</p></div>`;
}

/** Schematic SVG map (works offline): numbered stops in order, fitted to the customers. */
export function routeMap(stops, color, width = 520, height = 260) {
  const pts = stops.map((s, i) => ({ ...s, n: i + 1 })).filter(isLocated);
  if (!pts.length) return "";
  const lats = pts.map((s) => s.lat);
  const lngs = pts.map((s) => s.lng);
  const pad = 26;
  const spanLat = Math.max(0.01, Math.max(...lats) - Math.min(...lats));
  const spanLng = Math.max(0.01, Math.max(...lngs) - Math.min(...lngs));
  const scale = Math.min((width - pad * 2) / spanLng, (height - pad * 2) / spanLat);
  const x = (lng) => pad + (lng - Math.min(...lngs)) * scale + ((width - pad * 2) - spanLng * scale) / 2;
  const y = (lat) => pad + (Math.max(...lats) - lat) * scale + ((height - pad * 2) - spanLat * scale) / 2;
  const line = pts.map((s) => `${x(s.lng).toFixed(1)},${y(s.lat).toFixed(1)}`).join(" ");
  return `
    <svg class="route-map" viewBox="0 0 ${width} ${height}" role="img" aria-label="Route map">
      <rect width="${width}" height="${height}" rx="10" fill="#eef3ec"/>
      <g stroke="#d9e3d6" stroke-width="1">${[1, 2, 3].map((k) => `<line x1="0" x2="${width}" y1="${(height / 4) * k}" y2="${(height / 4) * k}"/><line y1="0" y2="${height}" x1="${(width / 4) * k}" x2="${(width / 4) * k}"/>`).join("")}</g>
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" opacity="0.85"/>
      ${pts.map((s) => `<g><circle cx="${x(s.lng).toFixed(1)}" cy="${y(s.lat).toFixed(1)}" r="10" fill="${color}" stroke="#fff" stroke-width="2"/><text x="${x(s.lng).toFixed(1)}" y="${(y(s.lat) + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${s.n}</text></g>`).join("")}
    </svg>`;
}

function sharedPayload(state, model, planIndex) {
  const v = deliveryView(state, model);
  const p = v.plans[planIndex];
  if (!p || !p.ordered.length) return null;
  return {
    date: v.period.from === v.period.to ? v.period.from : model.fixture.demoToday,
    truck: p.truck?.label || "",
    start: DELIVERY_CONFIG.start,
    color: p.color,
    stops: p.ordered.map((s, k) => ({ ...s, arrival: p.it.rows[k]?.arrival })),
  };
}

export function sharedRouteUrl(state, model, planIndex, print = false) {
  const payload = sharedPayload(state, model, planIndex);
  if (!payload) return "";
  return `${location.origin}${location.pathname}#/r/${encodeSharedRoute(payload)}${print ? "/print" : ""}`;
}

/** Public read-only page for the driver: no login, no prices. */
export function renderSharedRoute(lang, code) {
  const route = decodeSharedRoute(code);
  if (!route || !route.stops.length) {
    return `<main class="shared" data-testid="shared-route"><h1>${esc(L(lang, "Rota de entrega", "Delivery route"))}</h1><p>${esc(L(lang, "Link inválido.", "Invalid link."))}</p></main>`;
  }
  const kg = route.stops.reduce((s, x) => s + x.kg, 0);
  const links = mapsLinks(route.stops);
  return `
    <main class="shared" data-testid="shared-route">
      <h1>${esc(L(lang, "Rota de entrega", "Delivery route"))}</h1>
      <p class="small"><b>${esc(route.truck || L(lang, "caminhão", "truck"))}</b> · ${esc(formatDay(route.date, lang))} · ${route.stops.length} ${esc(L(lang, "entregas", "stops"))} · ${esc(kgText(kg, lang))} · ${esc(L(lang, "saída", "leaves"))} ${esc(route.start)}</p>
      ${routeMap(route.stops, route.color, 640, 300)}
      <div class="no-print shared-actions">
        ${links.map((l) => `<a class="primary-btn" href="${esc(l.url)}" target="_blank" rel="noreferrer">${esc(links.length > 1 ? L(lang, `Navegar ${l.from}–${l.to} no Google Maps`, `Navigate ${l.from}–${l.to} in Google Maps`) : L(lang, "Navegar no Google Maps", "Navigate in Google Maps"))}</a>`).join("")}
        <button type="button" class="ghost-btn" data-action="print">${esc(L(lang, "Imprimir / PDF", "Print / PDF"))}</button>
      </div>
      <table class="shared-table">
        <thead><tr><th>#</th><th>${esc(L(lang, "Cliente", "Customer"))}</th><th>kg</th><th>vol.</th><th>${esc(L(lang, "chega", "ETA"))}</th><th class="no-print"></th></tr></thead>
        <tbody>${route.stops.map((s) => `
          <tr><td>${s.n}</td><td>${esc(s.name)}<small>${esc([s.address, s.city].filter(Boolean).join(" · "))}</small></td><td>${s.kg}</td><td>${s.volumes || "—"}</td><td>${esc(s.arrival || "—")}</td>
          <td class="no-print">${isLocated(s) ? `<a href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}" target="_blank" rel="noreferrer">${esc(L(lang, "ir", "go"))}</a>` : `<small>${esc(L(lang, "sem local", "no location"))}</small>`}</td></tr>`).join("")}
        </tbody>
      </table>
      <p class="muted tiny">${esc(L(lang, "Km e horários estimados. Link só de leitura. Dados fictícios (Vale Verde Dairy).", "Estimated km and times. Read-only link. Fictional data (Vale Verde Dairy)."))}</p>
    </main>`;
}

/** Click handling for the planner. Returns true when the action belonged here. */
export function handleDeliveryClick(el, state, model) {
  const action = el.dataset.action;
  if (!action?.startsWith("dl-")) return false;
  const d = deliveryState(state);
  const i = Number(el.dataset.plan);
  const plan = d.plans[i];
  const v = deliveryView(state, model);
  const owner = v.owner;
  if (action === "dl-add" && d.plans.length < MAX_PLANS) d.plans.push(emptyPlan());
  if (action === "dl-remove" && d.plans.length > 1) {
    d.plans.splice(i, 1);
    state.ui.deliveryLinks = {};
  }
  if (action === "dl-truck") plan.truck = plan.truck === el.dataset.truck ? null : el.dataset.truck;
  if (action === "dl-all") plan.stops = [...new Set([...plan.stops, ...v.stops.filter((s) => !owner.has(s.id)).map((s) => s.id)])];
  if (action === "dl-none") plan.stops = [];
  if (action === "dl-open") state.ui.deliveryOpen = state.ui.deliveryOpen === el.dataset.key ? null : el.dataset.key;
  if (action === "dl-optimize") plan.order = optimizeOrder(v.plans[i].ordered).map((s) => s.id);
  if (action === "dl-move") plan.order = moveItem(v.plans[i].ordered.map((s) => s.id), Number(el.dataset.from), Number(el.dataset.to));
  if (action === "dl-period-reset") d.period = null;
  if (action === "dl-redelivery-add") addRedeliveries(el, state, model);
  if (action === "dl-redelivery-remove") {
    const row = (state.redeliveries || []).find((r) => r.id === el.dataset.id);
    if (row) row.removedAt = new Date().toISOString();
  }
  return true;
}

function addRedeliveries(el, state, model) {
  const lang = state.lang;
  const input = el.closest(".redelivery-box")?.querySelector("textarea");
  const { numbers, invalid, tooMany } = parseOrderNumbers(input?.value);
  state.ui.redeliveryNote = "";
  if (tooMany) {
    state.ui.redeliveryNote = L(lang, "No máximo 50 pedidos por vez.", "At most 50 orders at a time.");
    return;
  }
  if (invalid.length) state.ui.redeliveryNote = L(lang, `Não entendi: ${invalid.join(", ")}.`, `Could not read: ${invalid.join(", ")}.`);
  const now = new Date();
  state.redeliveries ||= [];
  for (const number of numbers) {
    if (state.redeliveries.some((r) => r.orderId === number && isActiveRedelivery(r))) continue;
    state.redeliveries.push(newRedelivery(number, now.toISOString(), model.user?.id ?? null));
  }
  // What the nightly job does, run once now on the demo ERP: check each number and take the first load snapshot.
  const pool = redeliveryPool(model.fixture);
  const active = state.redeliveries.filter(isActiveRedelivery);
  const seen = Object.fromEntries(active.filter((r) => pool[r.orderId]).map((r) => [r.orderId, pool[r.orderId].erp]));
  const { changes } = evaluateRedeliveries(active, seen, model.fixture.demoToday, now);
  for (const change of changes) Object.assign(state.redeliveries.find((r) => r.id === change.id), change);
  if (input) input.value = "";
}

export function handleDeliveryChange(target, state, model) {
  const action = target.dataset.action;
  if (!action?.startsWith("dl-")) return false;
  const d = deliveryState(state);
  const v = deliveryView(state, model);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (action === "dl-from" || action === "dl-to") {
    if (!iso.test(target.value)) return true;
    const next = { ...v.period, [action === "dl-from" ? "from" : "to"]: target.value };
    d.period = next.from <= next.to ? next : { from: next.to, to: next.from };
    return true;
  }
  const i = Number(target.dataset.plan);
  const plan = d.plans[i];
  const mine = new Set(plan.stops);
  const free = (id) => !v.owner.has(id) || v.owner.get(id) === i;
  if (action === "dl-stop" && free(target.dataset.id)) {
    if (target.checked) mine.add(target.dataset.id); else mine.delete(target.dataset.id);
  }
  if (action === "dl-sector") {
    for (const s of v.stops.filter((x) => x.sector === target.dataset.sector && free(x.id))) {
      if (target.checked) mine.add(s.id); else mine.delete(s.id);
    }
  }
  plan.stops = [...mine];
  return true;
}

/** Drag a row of the delivery order onto another row. */
export function handleDeliveryDrop(fromEl, toEl, state, model) {
  const i = Number(fromEl.dataset.plan);
  if (Number(toEl.dataset.plan) !== i) return false;
  const v = deliveryView(state, model);
  const d = deliveryState(state);
  d.plans[i].order = moveItem(v.plans[i].ordered.map((s) => s.id), Number(fromEl.dataset.index), Number(toEl.dataset.index));
  return true;
}
