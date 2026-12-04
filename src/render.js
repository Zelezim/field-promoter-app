import { contributions } from "../shared/score.js";
import { renderDelivery } from "./delivery.js";
import { renderManagement } from "./manage.js";
import { renderMapDialog } from "./checkin-map.js";
import { logoUrl, renderForgot, renderSetPassword } from "./auth-screens.js";
import { adhocDialog, priceBlock, quantityCell, stockoutBlock, timesLine, visitOf } from "./promoter.js";
import { roleTitle } from "../shared/roles.js";
import { canSeeTimes, isOpen, otherOpenVisit, splitAgenda, storeState } from "../shared/visits.js";
import { L } from "./text.js";
import { presentAudit, emailBody, DEFAULT_DAILY_QUOTA } from "../shared/audit-core.js";
import { defaultCounts } from "../shared/demo.js";
import { t } from "./i18n.js";
import {
  distanceMeters,
  esc,
  formatDay,
  formatDistance,
  formatLong,
  formatMoney,
  percent,
  productName,
  scoreTone,
  weekRange,
} from "./format.js";
import { activePromoterId, isDone } from "./model.js";

function draftFor(state, model, stop) {
  if (state.drafts[stop.id]) return state.drafts[stop.id];
  const seeded = defaultCounts(model.fixture, stop.storeId);
  return {
    counts: seeded.map(({ sku, onHand, facings }) => ({ sku, onHand, facings })),
    stockouts: seeded.filter((row) => row.reason).map((row) => ({ sku: row.sku, reason: row.reason })),
    photos: { before: null, after: null },
    checkin: null,
    prices: {},
  };
}

export function renderApp(state, model, route) {
  if (route.name === "forgot") return renderForgot(state);
  if (route.name === "set-password") return renderSetPassword(state, location.href);
  if (!model.user || route.name === "login") return renderLogin(state, model);
  const body = route.name === "delivery" && model.user.role === "manager"
    ? renderDelivery(state, model)
    : route.name === "dashboard"
    ? renderManagement(state, model)
    : route.name === "visit"
      ? renderVisit(state, model, route.stopId)
      : renderAgenda(state, model);
  return `${shellStart(state, model, route)}${body}${scoreDialog(state, model)}${renderMapDialog(state, model)}${adhocDialog(state, model)}</div></div>`;
}

function shellStart(state, model, route) {
  const lang = state.lang;
  const user = model.user;
  const pending = state.audits.filter((audit) => audit.servedBy === "device" && !audit.synced).length;
  const manager = user.role === "manager";
  const wide = state.ui.wide;
  const nav = `
    <a class="${route.name !== "dashboard" && route.name !== "delivery" ? "is-active" : ""}" href="#/agenda">${esc(t(lang, "nav_today"))}</a>
    ${manager ? `<a class="${route.name === "dashboard" ? "is-active" : ""}" href="#/dashboard">${esc(t(lang, "nav_dashboard"))}</a>` : ""}
    ${manager ? `<a class="${route.name === "delivery" ? "is-active" : ""}" href="#/delivery" data-testid="nav-delivery">${esc(t(lang, "nav_delivery"))}</a>` : ""}
  `;
  return `
    <div class="app ${wide ? "" : "is-narrow"}${route.name === "delivery" ? " is-full" : ""}">
      <aside class="rail">
        <a class="wordmark" href="${user.role === "manager" ? "#/dashboard" : "#/agenda"}">
          <img class="logo" src="${esc(logoUrl)}" alt="" width="36" height="36" />
          <span>${esc(t(lang, "brand"))}</span>
          <strong>${esc(t(lang, "product"))}</strong>
        </a>
        <nav class="rail-nav">${nav}</nav>
        <div class="rail-foot">
          <div class="who">
            <b>${esc(user.name)}</b>
            <span>${esc(roleTitle(user.role, user.jobTitle, lang))}${user.routeName && user.role === "promoter" ? ` · ${esc(user.routeName)}` : ""}</span>
          </div>
          <div class="segment" role="group" aria-label="Language">
            <button type="button" data-action="lang" data-lang="pt" data-testid="lang-pt" class="${lang === "pt" ? "is-active" : ""}">PT</button>
            <button type="button" data-action="lang" data-lang="en" data-testid="lang-en" class="${lang === "en" ? "is-active" : ""}">EN</button>
          </div>
          ${themeButton(state)}
          <button type="button" class="text-btn" data-action="reset">${esc(t(lang, "reset"))}</button>
          ${state.ui.installPrompt ? `<button type="button" class="text-btn" data-action="install">${esc(t(lang, "install"))}</button>` : ""}
        </div>
      </aside>
      <div class="workspace">
        <div class="banner">${esc(t(lang, "banner", { date: formatLong(model.fixture.demoToday, lang) }))}</div>
        <div class="statusline">
          <span class="pill ${state.ui.online ? "is-on" : ""}">${esc(state.ui.online ? t(lang, "online") : t(lang, "offline"))}</span>
          <span class="pill">${esc(t(lang, "outbox", { n: pending }))}</span>
          <button type="button" class="text-btn" data-action="sync">${esc(t(lang, "sync"))}</button>
          ${state.ui.syncNote ? `<span class="status-note">${esc(syncText(lang, state.ui.syncNote))}</span>` : ""}
        </div>
        ${wide ? "" : `<nav class="tabbar">${nav}</nav>`}
  `;
}

export function themeButton(state) {
  const dark = state.theme === "dark";
  return `<button type="button" class="text-btn theme-btn" data-action="theme" data-testid="theme-toggle" aria-pressed="${dark}">${esc(dark ? L(state.lang, "Tema claro", "Light theme") : L(state.lang, "Tema escuro", "Dark theme"))}</button>`;
}

function syncText(lang, note) {
  if (note === "offline") return t(lang, "sync_offline");
  if (note === "done") return t(lang, "sync_done");
  if (note === "empty") return t(lang, "sync_empty");
  if (note.startsWith("err:")) return t(lang, "sync_err", { error: note.slice(4) });
  return note;
}

function renderLogin(state, model) {
  const lang = state.lang;
  const people = model.fixture.people.filter((person) => person.role === "promoter" || person.role === "manager");
  return `
    <div class="login">
      <section class="login-brand">
        <div>
          <img class="logo-big" src="${esc(logoUrl)}" alt="" width="64" height="64" />
          <p class="kicker">${esc(t(lang, "login_kicker"))}</p>
          <h1>${esc(t(lang, "product"))}</h1>
          <p class="brand-name">${esc(t(lang, "brand"))}</p>
        </div>
        <div>
          <p class="lead">${esc(t(lang, "login_title"))}</p>
          <p class="quiet">${esc(t(lang, "login_lead"))}</p>
        </div>
        <p class="quiet small">${esc(t(lang, "login_note"))}</p>
      </section>
      <section class="login-panel">
        <div class="segment" role="group" aria-label="Language">
          <button type="button" data-action="lang" data-lang="pt" data-testid="lang-pt" class="${lang === "pt" ? "is-active" : ""}">PT</button>
          <button type="button" data-action="lang" data-lang="en" data-testid="lang-en" class="${lang === "en" ? "is-active" : ""}">EN</button>
        </div>
        ${themeButton(state)}
        <h2>${esc(t(lang, "choose"))}</h2>
        ${state.ui.authNotice === "password-set" ? `<p class="note ok">${esc(L(lang, "Senha definida.", "Password set."))}</p>` : ""}
        <div class="personas">
          ${people.map((person) => `
            <button type="button" class="persona" data-action="login" data-user="${esc(person.id)}" data-testid="persona-${esc(person.id)}">
              <span class="avatar">${esc(initials(person.name))}</span>
              <span>
                <b>${esc(person.name)}</b>
                <small>${esc(roleTitle(person.role, person.jobTitle, lang))}${person.routeName && person.role === "promoter" ? ` · ${esc(person.routeName)}` : ""}</small>
              </span>
            </button>
          `).join("")}
        </div>
        <p class="auth-links"><a href="#/forgot" data-testid="forgot-link">${esc(L(lang, "Esqueci minha senha", "Forgot my password"))}</a> · <a href="#/set-password?type=invite">${esc(L(lang, "Definir senha", "Set password"))}</a></p>
      </section>
    </div>
  `;
}

function initials(name) {
  return name.split(" ").slice(0, 2).map((part) => part[0]).join("");
}

function renderAgenda(state, model) {
  const lang = state.lang;
  const promoterId = activePromoterId(state, model);
  const stops = model.agenda.filter((stop) => stop.promoterId === promoterId);
  const parts = splitAgenda(stops, state.visits);
  const promoter = model.peopleById[promoterId];
  const range = weekRange(model.fixture.demoToday);
  const isPromoter = model.user.role === "promoter";
  const promoterSelect = !isPromoter ? `
    <label class="picker">${esc(t(lang, "promoter_pick"))}
      <select data-action="promoter">
        ${model.fixture.people.filter((person) => person.role === "promoter").map((person) => `
          <option value="${esc(person.id)}" ${person.id === promoterId ? "selected" : ""}>${esc(person.name)}</option>
        `).join("")}
      </select>
    </label>
  ` : "";
  const open = state.visits.find((v) => v.promoterId === promoterId && isOpen(v));
  const groups = ["morning", "afternoon"].map((shift) => {
    const items = stops.filter((stop) => stop.shift === shift);
    if (!items.length) return "";
    return `
      <section class="shift">
        <h3>${esc(t(lang, shift))}</h3>
        <div class="stops">
          ${items.map((stop) => stopCard(state, model, stop)).join("")}
        </div>
      </section>
    `;
  }).join("");
  return `
    <main class="page" data-testid="agenda">
      <header class="page-head">
        <div>
          <p class="kicker">${esc(promoter.routeName)} · ${esc(t(lang, "week_of", { start: formatDay(range.start, lang), end: formatDay(range.end, lang) }))}</p>
          <h2>${esc(formatLong(model.fixture.demoToday, lang))}</h2>
          <p class="quiet" data-testid="progress">${esc(t(lang, "progress", { done: parts.done.length, total: stops.length }))}${parts.in_progress.length ? ` · ${esc(L(lang, `${parts.in_progress.length} em andamento`, `${parts.in_progress.length} in progress`))}` : ""}</p>
        </div>
        <div class="head-actions">
          ${promoterSelect}
          ${isPromoter ? `<button type="button" class="primary" data-action="adhoc-open" data-testid="adhoc-open">+ ${esc(L(lang, "Adicionar cliente", "Add client"))}</button>` : ""}
        </div>
      </header>
      ${open && isPromoter ? `<p class="note open-note" data-testid="open-visit-note">${esc(L(lang, "Visita em andamento em", "Visit in progress at"))} <a href="#/visit/${encodeURIComponent(open.stopId)}">${esc(model.storesById[open.storeId].name)}</a>. ${esc(L(lang, "Faça o check-out antes de abrir outra loja.", "Check out before opening another store."))}</p>` : ""}
      ${groups}
    </main>
  `;
}

function stopCard(state, model, stop) {
  const lang = state.lang;
  const store = model.storesById[stop.storeId];
  const visit = visitOf(state, stop.id);
  const status = storeState(visit);
  const times = canSeeTimes(model.user.role) ? timesLine(lang, visit) : "";
  return `
    <article class="stop ${status === "done" ? "is-done" : ""} ${status === "in_progress" ? "is-open" : ""}">
      <button type="button" class="stop-open" data-action="open-stop" data-id="${esc(stop.id)}" data-testid="stop-${esc(stop.storeId)}">
        <span class="order">${stop.adhoc ? "+" : String(stop.order).padStart(2, "0")}</span>
        <span class="stop-copy">
          <b>${esc(store.name)}</b>
          <small>${esc(store.city)} · ${esc(t(lang, `channel_${store.channel}`))}</small>
          <span class="chips">${stop.adhoc ? `<i class="chip chip-info">${esc(L(lang, "Avulsa", "Ad-hoc"))}</i>` : ""}${status === "in_progress" ? `<i class="chip chip-warn">${esc(L(lang, "Em andamento", "In progress"))}</i>` : ""}${chips(lang, stop, store)}</span>
          ${times ? `<small class="meta times" data-testid="times">${esc(times)}</small>` : ""}
          ${stop.adhoc ? "" : `<small class="meta">${esc(t(lang, "shipped"))} ${esc(formatMoney(stop.volumeCents, lang))} · ${esc(recencyLabel(lang, stop))}</small>`}
        </span>
      </button>
      ${stop.adhoc ? "" : `<button type="button" class="score tone-${scoreTone(stop.score)}" style="--p:${stop.score}" data-action="open-score" data-id="${esc(stop.id)}" data-testid="score-${esc(stop.storeId)}" aria-label="${esc(t(lang, "why"))}">
        <b>${stop.score.toFixed(1)}</b>
      </button>`}
    </article>
  `;
}

function chips(lang, stop, store) {
  const items = [];
  if (store.keyAccount) items.push(["key", "chip_key"]);
  if (stop.stockoutEvents14d > 0) items.push(["alert", "chip_stockout"]);
  if (stop.lot && stop.lot.daysLeft <= 10) items.push(["alert", "chip_expiry"]);
  if (stop.daysSinceVisit == null || stop.daysSinceVisit >= 14) items.push(["warn", "chip_overdue"]);
  if (stop.frequency === "biweekly") items.push(["info", "chip_biweekly"]);
  return items.map(([tone, key]) => `<i class="chip chip-${tone}">${esc(t(lang, key))}</i>`).join("");
}

function recencyLabel(lang, stop) {
  if (stop.daysSinceVisit == null) return t(lang, "never");
  if (stop.daysSinceVisit === 1) return t(lang, "yesterday");
  return t(lang, "days_ago", { days: stop.daysSinceVisit });
}

function renderVisit(state, model, stopId) {
  const lang = state.lang;
  const stop = model.agenda.find((item) => item.id === stopId);
  if (!stop) {
    return `<main class="page"><p>${esc(t(lang, "back"))}</p></main>`;
  }
  const store = model.storesById[stop.storeId];
  const seller = model.peopleById[store.sellerId];
  const draft = draftFor(state, model, stop);
  const visit = visitOf(state, stop.id);
  const done = isDone(state, stop.id);
  const readonly = model.user.role !== "promoter" || model.user.id !== stop.promoterId;
  const audit = auditFor(state, stop, lang);
  const checkin = Boolean(visit?.checkinAt);
  return `
    <main class="page visit" data-testid="visit">
      <a class="back" href="#/agenda">${esc(t(lang, "back"))}</a>
      <header class="page-head visit-head">
        <div>
          <p class="kicker">${esc(t(lang, stop.shift))} · ${esc(t(lang, "order", { n: stop.order }))}</p>
          <h2>${esc(store.name)}</h2>
          <p class="quiet">${esc(store.address)}, ${esc(store.city)} · ${esc(t(lang, "seller"))}: ${esc(seller.name)}</p>
          ${canSeeTimes(model.user.role) && visit?.checkinAt ? `<p class="quiet small times">${esc(timesLine(lang, visit))}</p>` : ""}
        </div>
        ${stop.adhoc ? `<i class="chip chip-info">${esc(L(lang, "Visita avulsa", "Ad-hoc visit"))}</i>` : `<button type="button" class="score tone-${scoreTone(stop.score)}" style="--p:${stop.score}" data-action="open-score" data-id="${esc(stop.id)}" aria-label="${esc(t(lang, "why"))}">
          <b>${stop.score.toFixed(1)}</b>
        </button>`}
      </header>
      ${readonly ? `<p class="note">${esc(t(lang, "readonly"))}</p>` : ""}
      ${checkinBlock(lang, store, stop, visit, draft.checkin, state, model.storesById, readonly || done)}
      ${countBlock(state, model, stop, draft, readonly || done)}
      ${stockoutBlock(state, model, stop, draft, readonly || done)}
      ${photoBlock(lang, draft, readonly || done)}
      ${auditBlock(state, lang, audit, readonly || done, checkin)}
      <div class="visit-actions">
        ${done ? `<p class="done-flag">${esc(t(lang, "completed"))}</p>` : `
          <button type="button" class="primary" data-action="complete" data-id="${esc(stop.id)}" data-testid="complete" ${readonly || !checkin || !audit ? "disabled" : ""}>${esc(L(lang, "Fazer check-out e concluir", "Check out and finish"))}</button>
        `}
        ${state.ui.notice ? `<p class="note warn">${esc(noticeText(lang, state.ui.notice))}</p>` : ""}
      </div>
    </main>
  `;
}

function noticeText(lang, notice) {
  if (notice === "checkin") return t(lang, "checkin_need");
  if (notice === "audit") return t(lang, "audit_missing");
  if (notice === "quota") return t(lang, "quota_block");
  if (notice === "photo") return t(lang, "photo_large");
  if (notice.startsWith("open:")) return L(lang, `Você já tem uma visita aberta em ${notice.slice(5)}. Faça o check-out dela primeiro.`, `You already have an open visit at ${notice.slice(5)}. Check out of it first.`);
  return notice;
}

function checkinBlock(lang, store, stop, visit, point, state, names, locked) {
  let status = `<p class="quiet">${esc(t(lang, "checkin_help"))}</p>`;
  if (state.ui.geo === "wait") status = `<p class="quiet">${esc(t(lang, "geo_wait"))}</p>`;
  if (state.ui.geo === "denied") status = `<p class="note warn">${esc(t(lang, "checkin_denied"))}</p>`;
  if (state.ui.geo === "far" && state.ui.geoDistance != null) {
    status = `<p class="note warn">${esc(t(lang, "checkin_far", { distance: formatDistance(state.ui.geoDistance) }))}</p>`;
  }
  const other = otherOpenVisit(state.visits, stop.promoterId, stop.id);
  if (!visit?.checkinAt && other) {
    status = `<p class="note warn" data-testid="other-open">${esc(L(lang, "Há outra visita aberta:", "Another visit is open:"))} <a href="#/visit/${encodeURIComponent(other.stopId)}">${esc(names[other.storeId]?.name || other.storeId)}</a>. ${esc(L(lang, "Faça o check-out dela antes de abrir esta.", "Check out of it before opening this one."))}</p>`;
  }
  if (visit?.checkinAt) {
    status = visit.checkinAuto
      ? `<p class="note ok">${esc(L(lang, "Chegada registrada ao salvar o primeiro registro (sem GPS).", "Arrival recorded with your first record (no GPS)."))}</p>`
      : `<p class="note ok">${esc(point?.distanceM != null ? t(lang, "checkin_ok", { distance: formatDistance(point.distanceM) }) : L(lang, "Check-in feito.", "Checked in."))}</p>`;
  }
  return `
    <section class="card">
      <h3>1 · ${esc(t(lang, "checkin"))}</h3>
      ${status}
      ${locked || visit?.checkinAt ? "" : `
        <div class="row-actions">
          <button type="button" class="primary" data-action="checkin-demo" data-id="${esc(stop.id)}" data-testid="checkin-demo" ${other ? "disabled" : ""}>${esc(t(lang, "checkin_demo"))}</button>
          <button type="button" class="ghost" data-action="checkin-device" data-id="${esc(stop.id)}" ${other ? "disabled" : ""}>${esc(t(lang, "checkin_device"))}</button>
        </div>
      `}
    </section>
  `;
}

function countBlock(state, model, stop, draft, locked) {
  const lang = state.lang;
  const rows = draft.counts.map((count) => {
    const product = model.productsBySku[count.sku];
    const weight = quantityCell(lang, stop.id, count, product, locked);
    return `
      <div class="sku">
        <div>
          <b>${esc(productName(product, lang))}</b>
          <small>${esc(t(lang, `cat_${product.category}`))} · ${esc(product.sku)} · ${esc(t(lang, "target", { n: product.facings }))}</small>
        </div>
        ${weight || stepper(lang, stop.id, count, "onHand", locked)}
        ${stepper(lang, stop.id, count, "facings", locked)}
        <div class="sku-extra">${priceBlock(state, lang, stop.id, count.sku, locked)}</div>
      </div>
    `;
  }).join("");
  return `
    <section class="card">
      <h3>2 · ${esc(t(lang, "count"))}</h3>
      <p class="quiet">${esc(L(lang, "Conte o estoque e as frentes. Itens vendidos por peso entram em peças e ficam guardados em kg. A ruptura é registrada no próximo bloco.", "Count stock and facings. By-weight items are typed in pieces and kept in kg. Stock-outs are registered in the next block."))}</p>
      <div class="sku-head"><span></span><span>${esc(t(lang, "on_hand"))}</span><span>${esc(t(lang, "facings"))}</span></div>
      ${rows}
    </section>
  `;
}

function stepper(lang, stopId, count, field, locked) {
  return `
    <div class="stepper" aria-label="${esc(t(lang, field === "onHand" ? "on_hand" : "facings"))}">
      <button type="button" data-action="bump" data-id="${esc(stopId)}" data-sku="${esc(count.sku)}" data-field="${field}" data-delta="-1" ${locked ? "disabled" : ""}>−</button>
      <span>${count[field]}</span>
      <button type="button" data-action="bump" data-id="${esc(stopId)}" data-sku="${esc(count.sku)}" data-field="${field}" data-delta="1" ${locked ? "disabled" : ""}>+</button>
    </div>
  `;
}

function photoBlock(lang, draft, locked) {
  return `
    <section class="card">
      <h3>4 · ${esc(t(lang, "photo"))}</h3>
      <p class="quiet">${esc(t(lang, "photo_help"))}</p>
      <div class="photos">
        ${photoSlot(lang, "before", draft.photos.before, locked)}
        ${photoSlot(lang, "after", draft.photos.after, locked)}
      </div>
    </section>
  `;
}

function photoSlot(lang, kind, src, locked) {
  return `
    <figure>
      ${src ? `<img alt="${esc(t(lang, kind))}" src="${esc(src)}" />` : `<div class="photo-empty">${esc(t(lang, kind))}</div>`}
      <figcaption>${esc(t(lang, kind))}</figcaption>
      ${locked ? "" : `
        <div class="row-actions">
          <button type="button" class="ghost" data-action="sample-photo" data-kind="${kind}">${esc(t(lang, "sample"))}</button>
          <label class="ghost file">${esc(t(lang, "upload"))}<input type="file" accept="image/*" capture="environment" data-action="photo" data-kind="${kind}" /></label>
        </div>
      `}
    </figure>
  `;
}

function auditFor(state, stop, lang) {
  const linked = [...state.audits].reverse().find((audit) => audit.visitId === `draft:${stop.id}`);
  return linked ? presentAudit(linked, lang) : null;
}

function auditBlock(state, lang, audit, locked, checkedIn) {
  const quota = state.ui.quota;
  const remaining = quota ? quota.remaining : Math.max(DEFAULT_DAILY_QUOTA - state.deviceQuotaUsed, 0);
  return `
    <section class="card" data-testid="audit-panel">
      <h3>5 · ${esc(t(lang, "audit"))}</h3>
      <p class="quiet">${esc(t(lang, "quota", { remaining }))}</p>
      ${locked && !audit ? "" : audit ? "" : `
        <button type="button" class="primary" data-action="run-audit" data-testid="run-audit" ${state.ui.busy || !checkedIn ? "disabled" : ""}>${esc(state.ui.busy ? t(lang, "running") : t(lang, "run_audit"))}</button>
      `}
      ${audit ? auditView(lang, audit) : ""}
    </section>
  `;
}

function auditView(lang, audit) {
  const swot = audit.swot || {};
  return `
    <div data-testid="audit-result">
      <div class="exec">
        <strong>${audit.executionScore}</strong>
        <span>${esc(t(lang, "execution"))}</span>
      </div>
      <p>${esc(audit.summary || "")}</p>
      <p class="quiet">${esc(audit.servedBy === "server" ? t(lang, "server_note") : t(lang, "device_note"))}</p>
      <dl class="metrics">
        <div><dt>${esc(t(lang, "planogram"))}</dt><dd>${percent(audit.planogramCompliance)}</dd></div>
        <div><dt>${esc(t(lang, "price"))}</dt><dd>${percent(audit.priceVisibility)}</dd></div>
        <div><dt>${esc(t(lang, "fefo"))}</dt><dd>${esc(audit.fefo?.compliant ? t(lang, "fefo_ok") : t(lang, "fefo_bad"))}</dd></div>
      </dl>
      <p class="quiet">${esc(audit.fefo?.notes || "")}</p>
      ${listBlock(lang, "defects", audit.defects)}
      ${listBlock(lang, "opportunities", audit.opportunities)}
      <div class="swot">
        ${["strengths", "weaknesses", "opportunities", "threats"].map((key) => `
          <section>
            <h4>${esc(t(lang, `swot_${key[0]}`))}</h4>
            <ul>${(swot[key] || []).map((item) => `<li>${esc(item)}</li>`).join("") || `<li>${esc(t(lang, "none"))}</li>`}</ul>
          </section>
        `).join("")}
      </div>
      ${(audit.expiryRisks || []).length ? `
        <h4>${esc(t(lang, "expiry_risks"))}</h4>
        <ul>${audit.expiryRisks.map((risk) => `<li>${esc(risk.sku)} · ${esc(t(lang, "days_left", { days: risk.daysLeft }))}. ${esc(risk.action || "")}</li>`).join("")}</ul>
      ` : ""}
      ${audit.notify ? `
        <div class="email">
          <h4>${esc(t(lang, "email"))}</h4>
          <p class="quiet">${esc(t(lang, "email_help"))}</p>
          <p><b>${esc(t(lang, "to"))}:</b> ${esc((audit.notify.to || []).join(", "))}</p>
          <p><b>${esc(audit.notify.subject || "")}</b></p>
          <pre>${esc(emailBody(audit))}</pre>
        </div>
      ` : ""}
    </div>
  `;
}

function listBlock(lang, key, items) {
  const rows = items || [];
  return `
    <h4>${esc(t(lang, key))}</h4>
    <ul>${rows.length ? rows.map((item) => `<li>${esc(item.detail || item.type || "")}</li>`).join("") : `<li>${esc(t(lang, "none"))}</li>`}</ul>
  `;
}

function scoreDialog(state, model) {
  if (!state.ui.scoreStopId) return "";
  const lang = state.lang;
  const stop = model.agenda.find((item) => item.id === state.ui.scoreStopId);
  if (!stop) return "";
  const store = model.storesById[stop.storeId];
  const product = stop.lot ? model.productsBySku[stop.lot.sku] : null;
  const rows = contributions(stop.parts);
  const labels = {
    volume: "w_volume",
    abc: "w_abc",
    recency: "w_recency",
    stockout: "w_stockout",
    keyAccount: "w_key",
    expiry: "w_expiry",
  };
  const hints = {
    volume: t(lang, "h_volume", { money: formatMoney(stop.volumeCents, lang) }),
    abc: t(lang, "h_abc", { curve: store.abc }),
    recency: stop.daysSinceVisit == null
      ? `${t(lang, "never")}. ${t(lang, "h_recency")}`
      : `${t(lang, "days_ago", { days: stop.daysSinceVisit })}. ${t(lang, "h_recency")}`,
    stockout: t(lang, "h_stockout", { events: stop.stockoutEvents14d }),
    keyAccount: `${t(lang, "h_key")}: ${store.keyAccount ? t(lang, "yes") : t(lang, "no")}`,
    expiry: stop.lot
      ? `${t(lang, "h_expiry")} ${t(lang, "lot_line", {
        sku: productName(product, lang),
        invoice: stop.lot.invoiceDate,
        days: stop.lot.daysLeft,
      })}`
      : t(lang, "h_expiry"),
  };
  return `
    <div class="overlay" data-action="close-score">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="score-title" data-action="noop" data-testid="score-dialog">
        <header>
          <div>
            <p class="kicker">${esc(store.name)}</p>
            <h3 id="score-title">${esc(t(lang, "why"))}</h3>
          </div>
          <button type="button" class="score tone-${scoreTone(stop.score)}" style="--p:${stop.score}"><b>${stop.score.toFixed(1)}</b></button>
        </header>
        <p class="quiet">${esc(t(lang, "formula"))}</p>
        <ol class="breakdown">
          ${rows.map((row) => `
            <li>
              <div>
                <b>${esc(t(lang, labels[row.key]))}</b>
                <small>${esc(hints[row.key])}</small>
              </div>
              <span class="weight">${Math.round(row.weight * 100)}%</span>
              <span class="bar"><i style="width:${Math.round(row.component * 100)}%"></i></span>
              <b>${row.points.toFixed(1)}</b>
            </li>
          `).join("")}
        </ol>
        <button type="button" class="ghost" data-action="close-score">${esc(t(lang, "close"))}</button>
      </div>
    </div>
  `;
}

/** The demo clock is stopped on one day; the time of day is the real one, written without a zone like the seeds. */
export function demoNow(today) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${today}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}Z`;
}

export function demoPosition(store, today) {
  const lat = store.lat + 0.00012;
  const lng = store.lng + 0.00008;
  return {
    lat,
    lng,
    accuracyM: 12,
    at: demoNow(today),
    distanceM: Math.round(distanceMeters(store.lat, store.lng, lat, lng)),
    source: "demo",
  };
}

export { distanceMeters, draftFor };
