// Field blocks added to the visit page and the agenda: by-weight counts, shelf price, stock-out picker with
// voice notes, check-out times, and the "add client" sheet. Same string-template style as render.js.
import { adhocStop, portfolioOf, searchPortfolio } from "../shared/adhoc.js";
import { formatSeconds } from "../shared/audio.js";
import { addToBatch, batchIssues } from "../shared/stockout-batch.js";
import { dayMonth, invoicedSkus, onlyInvoiced, pickerMode } from "../shared/invoiced.js";
import { formatReais, hasDivergentPrice, PRICE_TAGS } from "../shared/price.js";
import { STOCKOUT_REASONS } from "../shared/reasons.js";
import { clockTime, formatDuration, minutesBetween } from "../shared/visits.js";
import { kgHint, pieceFactorKg, quantityText, isKgUnit } from "../shared/weight.js";
import { esc, productName } from "./format.js";
import { t } from "./i18n.js";
import { L } from "./text.js";

export { adhocStop, addToBatch };

export const visitOf = (state, stopId) => state.visits.find((visit) => visit.stopId === stopId) || null;

/** Arrival and departure for the manager, e.g. "09:02 → 09:38 · 36 min". Never shown to promoters. */
export function timesLine(lang, visit) {
  if (!visit?.checkinAt) return "";
  const minutes = visit.durationMin ?? minutesBetween(visit.checkinAt, visit.checkoutAt);
  const left = visit.checkoutAt ? clockTime(visit.checkoutAt) : L(lang, "na loja", "in store");
  return `${clockTime(visit.checkinAt)} → ${left}${minutes != null && visit.checkoutAt ? ` · ${formatDuration(minutes)}` : ""}`;
}

// ---------------------------------------------------------------- count fields

/** Quantity cell: stepper for units, a typed field for by-weight products (pieces, kg kept underneath). */
export function quantityCell(lang, stopId, count, product, locked) {
  if (!isKgUnit(product.unit)) return null;
  const factor = pieceFactorKg(product);
  const typed = quantityText(count.onHand, factor, lang);
  const hint = factor && count.onHand ? kgHint(count.onHand, lang) : "";
  return `
    <div class="qty-weight" aria-label="${esc(t(lang, "on_hand"))}">
      <input type="text" inputmode="decimal" data-action="qty" data-id="${esc(stopId)}" data-sku="${esc(count.sku)}" value="${esc(typed)}"
        placeholder="0" aria-label="${esc(factor ? L(lang, "Peças", "Pieces") : "kg")}" ${locked ? "disabled" : ""} />
      <span class="unit">${esc(factor ? L(lang, "peças", "pieces") : "kg")}</span>
      ${hint ? `<small class="kg-hint">${esc(hint)}</small>` : factor ? "" : `<small class="kg-hint">${esc(L(lang, "digite em kg", "type in kg"))}</small>`}
    </div>`;
}

/** Shelf price, optional per SKU. Open on demand; stays open once filled. */
export function priceBlock(state, lang, stopId, sku, locked) {
  const draft = state.drafts[stopId];
  const entry = draft?.prices?.[sku] || {};
  const filled = hasDivergentPrice(entry);
  const open = state.ui.priceOpen?.[`${stopId}|${sku}`] || filled;
  if (!open) {
    return locked ? "" : `<button type="button" class="link-btn" data-action="price-toggle" data-id="${esc(stopId)}" data-sku="${esc(sku)}">+ ${esc(L(lang, "Preço divergente", "Divergent price"))}</button>`;
  }
  return `
    <div class="price-row">
      <label>${esc(L(lang, "Preço na gôndola", "Shelf price"))}
        <input type="text" inputmode="numeric" data-action="price" data-id="${esc(stopId)}" data-sku="${esc(sku)}" value="${esc(filled ? formatReais(entry.price, lang) : "")}" placeholder="R$ 0,00" ${locked ? "disabled" : ""} />
      </label>
      <div class="price-tags">
        ${PRICE_TAGS.map((tag) => `<button type="button" class="chip ${entry.tag === tag ? "chip-warn" : ""}" data-action="price-tag" data-id="${esc(stopId)}" data-sku="${esc(sku)}" data-tag="${tag}" aria-pressed="${entry.tag === tag}" ${locked ? "disabled" : ""}>${esc(tag === "too_high" ? L(lang, "Muito alto", "Too high") : L(lang, "Muito baixo", "Too low"))}</button>`).join("")}
      </div>
      <input type="text" maxlength="200" data-action="price-note" data-id="${esc(stopId)}" data-sku="${esc(sku)}" value="${esc(entry.note || "")}" placeholder="${esc(L(lang, "Observação (opcional)", "Note (optional)"))}" ${locked ? "disabled" : ""} />
    </div>`;
}

// ---------------------------------------------------------------- stock-out picker

function reasonLabel(lang, reason) {
  return t(lang, `reason_${reason}`);
}

function noteControl(state, lang, item, locked) {
  const note = state.notes.find((n) => n.id === item.noteId);
  if (note) {
    return `<span class="note-chip"><button type="button" class="link-btn" data-action="play-note" data-note="${esc(note.id)}" aria-label="${esc(L(lang, "Ouvir", "Play"))}">▶ ${esc(formatSeconds(note.seconds))}</button>
      ${locked ? "" : `<button type="button" class="link-btn" data-action="drop-note" data-sku="${esc(item.sku)}" aria-label="${esc(L(lang, "Apagar áudio", "Delete audio"))}">✕</button>`}</span>`;
  }
  if (locked) return "";
  if (state.ui.recording === item.sku) {
    return `<button type="button" class="chip chip-alert rec" data-action="rec-stop" data-sku="${esc(item.sku)}">■ ${esc(L(lang, "Parar gravação", "Stop recording"))}</button>`;
  }
  const canRecord = typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia;
  return `${canRecord ? `<button type="button" class="chip" data-action="rec-start" data-sku="${esc(item.sku)}">🎙 ${esc(L(lang, "Gravar áudio", "Record audio"))}</button>` : ""}
    <button type="button" class="chip" data-action="note-demo" data-sku="${esc(item.sku)}">${esc(L(lang, "Áudio de exemplo", "Sample audio"))}</button>`;
}

/** Card 3 of the visit: register stock-outs for several products at once, each with its reason and optional voice note. */
export function stockoutBlock(state, model, stop, draft, locked) {
  const lang = state.lang;
  const inDraft = new Set(draft.stockouts.map((row) => row.sku));
  const inBatch = new Set(state.ui.batch.map((item) => item.sku));
  const invoiced = invoicedSkus(model.fixture.invoices, stop.storeId, model.fixture.demoToday, 90);
  const mode = pickerMode(model.fixture.products, invoiced, state.ui.showAll);
  const base = mode.mode === "invoiced" ? onlyInvoiced(model.fixture.products, invoiced) : model.fixture.products;
  const candidates = base.filter((product) => !inDraft.has(product.sku) && !inBatch.has(product.sku));
  const issues = batchIssues(state.ui.batch);
  const registered = draft.stockouts.map((row) => {
    const product = model.productsBySku[row.sku];
    return `<li><b>${esc(productName(product, lang))}</b><span class="chip chip-alert">${esc(reasonLabel(lang, row.reason))}</span>${noteControl(state, lang, { sku: row.sku, noteId: row.noteId }, true)}</li>`;
  }).join("");
  return `
    <section class="card" data-testid="stockout-card">
      <h3>3 · ${esc(L(lang, "Ruptura", "Stock-out"))}</h3>
      <p class="quiet">${esc(L(lang, "Marque vários produtos de uma vez, cada um com o seu motivo. Só aparecem os faturados para esta loja nos últimos 90 dias.", "Tick several products at once, each with its own reason. Only products invoiced to this store in the last 90 days are offered."))}</p>
      ${registered ? `<ul class="so-list" data-testid="so-registered">${registered}</ul>` : ""}
      ${locked ? "" : `
        ${state.ui.batch.length ? `
          <div class="batch" data-testid="batch">
            ${state.ui.batch.map((item) => `
              <div class="batch-item">
                <div class="batch-head"><b>${esc(productName(model.productsBySku[item.sku], lang))}</b>
                  <button type="button" class="link-btn" data-action="batch-drop" data-sku="${esc(item.sku)}" aria-label="${esc(L(lang, "Tirar", "Remove"))}">✕</button></div>
                <div class="reasons">
                  ${STOCKOUT_REASONS.map((reason) => `<button type="button" class="chip ${item.reason === reason ? "chip-alert" : ""}" data-action="batch-reason" data-sku="${esc(item.sku)}" data-reason="${reason}" aria-pressed="${item.reason === reason}">${esc(reasonLabel(lang, reason))}</button>`).join("")}
                </div>
                <div class="note-row">${noteControl(state, lang, item, false)}</div>
              </div>`).join("")}
            <div class="row-actions">
              <button type="button" class="primary" data-action="batch-register" data-id="${esc(stop.id)}" data-testid="batch-register" ${issues.length ? "disabled" : ""}>${esc(L(lang, `Registrar ${state.ui.batch.length} ruptura(s)`, `Register ${state.ui.batch.length} stock-out(s)`))}</button>
              ${issues.length ? `<small class="quiet">${esc(issues[0] === "empty" ? "" : L(lang, `Falta o motivo de ${issues[0].slice(7)} produto(s).`, `${issues[0].slice(7)} product(s) still need a reason.`))}</small>` : ""}
            </div>
          </div>` : ""}
        <h4>${esc(L(lang, "Adicionar produto", "Add a product"))}</h4>
        ${mode.noHistory ? `<p class="note warn">${esc(L(lang, "Esta loja não tem faturamento nos últimos 90 dias: mostrando o catálogo inteiro.", "This store has no invoices in the last 90 days: showing the whole catalog."))}</p>` : ""}
        <div class="picker-list" data-testid="so-picker">
          ${candidates.map((product) => `
            <button type="button" class="pick" data-action="batch-add" data-sku="${esc(product.sku)}">
              <span>+ ${esc(productName(product, lang))}</span>
              <small>${invoiced.has(product.sku) ? esc(L(lang, `faturado em ${dayMonth(invoiced.get(product.sku).lastSale, "pt")}`, `invoiced ${dayMonth(invoiced.get(product.sku).lastSale, "en")}`)) : esc(L(lang, "sem faturamento recente", "not invoiced lately"))}</small>
            </button>`).join("") || `<p class="quiet">${esc(L(lang, "Nada mais a adicionar.", "Nothing left to add."))}</p>`}
        </div>
        ${mode.canToggle ? `<button type="button" class="link-btn" data-action="show-all" data-testid="show-all">${esc(state.ui.showAll ? L(lang, "Só os faturados", "Invoiced only") : L(lang, "Ver todos os produtos", "Show all products"))}</button>` : ""}
      `}
    </section>`;
}

// ---------------------------------------------------------------- add client (ad-hoc visit)

/** Sheet with the promoter's own portfolio. Adds a store to today's agenda in the morning or afternoon. */
export function adhocDialog(state, model) {
  if (!state.ui.adhocOpen || model.user?.role !== "promoter") return "";
  const lang = state.lang;
  const promoterId = model.user.id;
  const today = model.fixture.demoToday;
  const mine = model.agenda.filter((stop) => stop.promoterId === promoterId);
  const onAgenda = new Set(mine.map((stop) => stop.storeId));
  const portfolio = portfolioOf(model.fixture.routes, model.fixture.stores, promoterId);
  const results = searchPortfolio(portfolio, state.ui.adhocTerm, onAgenda, 8);
  const picked = results.find((store) => store.id === state.ui.adhocPick) || portfolio.find((store) => store.id === state.ui.adhocPick);
  const shiftStops = mine.filter((stop) => stop.shift === state.ui.adhocShift);
  return `
    <div class="overlay" data-action="adhoc-close">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="adhoc-title" data-action="noop" data-testid="adhoc-dialog">
        <header><div><p class="kicker">${esc(L(lang, "Visita avulsa", "Ad-hoc visit"))}</p><h3 id="adhoc-title">${esc(L(lang, "Adicionar cliente", "Add client"))}</h3></div></header>
        <p class="quiet">${esc(L(lang, "Escolha uma loja da sua carteira para visitar hoje, fora do roteiro.", "Pick a store from your own portfolio to visit today, outside the route."))}</p>
        <label class="picker">${esc(L(lang, "Buscar loja", "Search stores"))}
          <input type="search" data-action="adhoc-term" value="${esc(state.ui.adhocTerm)}" placeholder="${esc(L(lang, "nome, cidade ou endereço", "name, city or address"))}" autocomplete="off" />
        </label>
        <ul class="adhoc-results" data-testid="adhoc-results">
          ${results.map((store) => `
            <li><button type="button" class="pick ${store.id === state.ui.adhocPick ? "is-picked" : ""}" data-action="adhoc-pick" data-store="${esc(store.id)}" ${store.onAgenda ? "disabled" : ""}>
              <span>${esc(store.name)}</span><small>${esc(store.city)}${store.onAgenda ? ` · ${esc(L(lang, "já no roteiro de hoje", "already on today's agenda"))}` : ""}</small></button></li>`).join("") || `<li class="quiet">${esc(L(lang, "Nenhuma loja encontrada.", "No store found."))}</li>`}
        </ul>
        <div class="adhoc-form">
          <div class="segment" role="group" aria-label="${esc(t(lang, "shift"))}">
            ${["morning", "afternoon"].map((shift) => `<button type="button" data-action="adhoc-shift" data-shift="${shift}" class="${state.ui.adhocShift === shift ? "is-active" : ""}">${esc(t(lang, shift))}</button>`).join("")}
          </div>
          <div class="segment" role="group" aria-label="${esc(L(lang, "Posição", "Position"))}">
            ${[["first", L(lang, "Primeiro", "First")], ["after", L(lang, "Depois de…", "After…")], ["last", L(lang, "Último", "Last")]].map(([key, label]) => `<button type="button" data-action="adhoc-position" data-position="${key}" class="${state.ui.adhocPosition === key ? "is-active" : ""}">${esc(label)}</button>`).join("")}
          </div>
          ${state.ui.adhocPosition === "after" ? `
            <label class="picker">${esc(L(lang, "Depois de qual loja", "After which store"))}
              <select data-action="adhoc-after">
                <option value="">—</option>
                ${shiftStops.map((stop) => `<option value="${esc(stop.id)}" ${state.ui.adhocAfter === stop.id ? "selected" : ""}>${esc(model.storesById[stop.storeId].name)}</option>`).join("")}
              </select>
            </label>` : ""}
        </div>
        ${state.ui.adhocError ? `<p class="note warn">${esc(state.ui.adhocError)}</p>` : ""}
        <div class="row-actions">
          <button type="button" class="primary" data-action="adhoc-save" data-testid="adhoc-save" ${picked ? "" : "disabled"}>${esc(picked ? L(lang, `Adicionar ${picked.name}`, `Add ${picked.name}`) : L(lang, "Escolha uma loja", "Pick a store"))}</button>
          <button type="button" class="ghost" data-action="adhoc-close">${esc(t(lang, "close"))}</button>
        </div>
        <small class="quiet">${esc(L(lang, `Hoje: ${today}. A visita fica marcada como avulsa e o ETL noturno não a cancela.`, `Today: ${today}. The visit is flagged as ad-hoc and the nightly job never cancels it.`))}</small>
      </div>
    </div>`;
}

