// Manager desk: eight tabs. The section tabs are navigation; the period filter is a separate, smaller control.
import { presentAudit } from "../shared/audit-core.js";
import { formatSeconds } from "../shared/audio.js";
import { assessVisit, formatMeters } from "../shared/geo.js";
import { billingByStore, billingTotals } from "../shared/billing.js";
import { calcPeriod, change, countStatus, dayCoverage, daySequence, periodFor, rankPromoters, stockoutAnalysis, storeFrequency, weeklyAgenda } from "../shared/bi.js";
import { loadStatus } from "../shared/etl-status.js";
import { formatReais, priceRows, priceSummary } from "../shared/price.js";
import { clockTime, formatDuration, minutesBetween, storeState } from "../shared/visits.js";
import { biData } from "./model.js";
import { esc, formatDay, formatLong, formatMoney, productName, scoreTone } from "./format.js";
import { t } from "./i18n.js";
import { L } from "./text.js";

export const TABS = ["summary", "promoters", "stores", "stockouts", "prices", "coverage", "notes", "audits"];
const PERIOD_TABS = new Set(["summary", "promoters", "stores", "stockouts", "prices"]);
const DAY_TABS = new Set(["coverage", "notes"]);

const LABELS = {
  summary: ["Resumo", "Summary"],
  promoters: ["Promotores", "Promoters"],
  stores: ["Lojas e frequência", "Stores & frequency"],
  stockouts: ["Rupturas", "Stock-outs"],
  prices: ["Preços divergentes", "Divergent prices"],
  coverage: ["Cobertura do dia", "Day coverage"],
  notes: ["Rupturas do dia (áudios)", "Voice notes"],
  audits: ["Laudos", "Audit reports"],
};

const statusText = (lang, status) => ({
  on_track: L(lang, "Em dia", "On track"),
  late: L(lang, "Atrasada", "Late"),
  never: L(lang, "Sem visita", "No visit"),
}[status]);

function bar(ratio, tone = "") {
  return `<span class="bar ${tone}"><i style="width:${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%"></i></span>`;
}

function delta(lang, now, before, suffix = "") {
  const c = change(now, before);
  if (!c || c.diff === 0) return "";
  const up = c.diff > 0;
  return `<small class="delta ${up ? "up" : "down"}">${up ? "▲" : "▼"} ${Math.abs(c.diff)}${suffix} ${esc(L(lang, "vs. anterior", "vs. previous"))}</small>`;
}

function kpiCard(label, value, hint, extra = "") {
  return `<article class="kpi"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(hint)}</small>${extra}</article>`;
}

/** Daily planned vs fulfilled, as an SVG bar chart. */
function dailyChart(lang, perDay) {
  if (!perDay.length) return "";
  const max = Math.max(1, ...perDay.map((d) => d.planned));
  const w = 640;
  const h = 150;
  const slot = w / perDay.length;
  const bw = Math.max(4, Math.min(22, slot * 0.6));
  const bars = perDay.map((d, i) => {
    const x = i * slot + (slot - bw) / 2;
    const hp = (d.planned / max) * (h - 28);
    const hf = (d.fulfilled / max) * (h - 28);
    const label = perDay.length <= 14 || i % Math.ceil(perDay.length / 10) === 0 ? `<text class="c-label" x="${(x + bw / 2).toFixed(1)}" y="${h - 4}" text-anchor="middle">${d.date.slice(8)}</text>` : "";
    return `<rect class="c-planned" x="${x.toFixed(1)}" y="${(h - 18 - hp).toFixed(1)}" width="${bw.toFixed(1)}" height="${hp.toFixed(1)}" rx="3"/>
      <rect class="c-done" x="${x.toFixed(1)}" y="${(h - 18 - hf).toFixed(1)}" width="${bw.toFixed(1)}" height="${hf.toFixed(1)}" rx="3"/>${label}`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(L(lang, "Visitas por dia", "Visits per day"))}">${bars}</svg>
    <p class="legend"><i class="c-planned"></i>${esc(L(lang, "Previstas", "Planned"))} <i class="c-done"></i>${esc(L(lang, "Cumpridas", "Fulfilled"))}</p>`;
}

function donut(counts, lang) {
  const total = counts.on_track + counts.late + counts.never || 1;
  const parts = [["on_track", "var(--ok)"], ["late", "var(--warn)"], ["never", "var(--bad)"]];
  let acc = 0;
  const arcs = parts.map(([key, color]) => {
    const share = counts[key] / total;
    const dash = `${(share * 100).toFixed(2)} ${(100 - share * 100).toFixed(2)}`;
    const out = `<circle r="15.9155" cx="21" cy="21" fill="none" stroke="${color}" stroke-width="7" stroke-dasharray="${dash}" stroke-dashoffset="${(25 - acc * 100).toFixed(2)}"/>`;
    acc += share;
    return counts[key] ? out : "";
  }).join("");
  return `<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="${esc(L(lang, "Situação das lojas", "Store status"))}">${arcs}<text x="21" y="23.5" text-anchor="middle">${total}</text></svg>
    <ul>${parts.map(([key, color]) => `<li><i style="background:${color}"></i>${esc(statusText(lang, key))} <b>${counts[key]}</b></li>`).join("")}</ul></div>`;
}

// ------------------------------------------------------------------ shell

function filters(state, model, tab) {
  const lang = state.lang;
  const team = state.ui.team || "";
  const promoters = model.fixture.people.filter((p) => p.role === "promoter");
  const teamPicker = `<label class="picker inline">${esc(L(lang, "Equipe", "Team"))}
    <select data-action="team"><option value="">${esc(L(lang, "Todos", "All"))}</option>${promoters.map((p) => `<option value="${esc(p.id)}" ${team === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>`;
  if (PERIOD_TABS.has(tab)) {
    const { kind, from, to } = state.ui.period;
    const p = periodFor(kind, model.fixture.demoToday, from, to);
    return `<div class="filter-bar">
      <div class="filter-period">
        <span class="filter-label">${esc(L(lang, "Período", "Period"))}</span>
        <div class="segmented" role="group" aria-label="${esc(L(lang, "Período", "Period"))}">
          ${[["week", L(lang, "Semana", "Week")], ["month", L(lang, "Mês", "Month")], ["custom", L(lang, "Escolher", "Custom")]].map(([key, label]) => `<button type="button" data-action="period" data-kind="${key}" aria-pressed="${kind === key}" class="${kind === key ? "is-active" : ""}">${esc(label)}</button>`).join("")}
        </div>
        ${kind === "custom" ? `<input type="date" data-action="period-from" value="${esc(p.start)}" max="${esc(model.fixture.demoToday)}" aria-label="${esc(L(lang, "De", "From"))}" /><input type="date" data-action="period-to" value="${esc(p.end)}" max="${esc(model.fixture.demoToday)}" aria-label="${esc(L(lang, "Até", "To"))}" />` : `<span class="quiet small">${esc(formatDay(p.start, lang))} – ${esc(formatDay(p.end, lang))}</span>`}
      </div>
      ${teamPicker}
    </div>`;
  }
  if (DAY_TABS.has(tab)) {
    const day = state.ui.day || model.fixture.demoToday;
    return `<div class="filter-bar">
      <div class="filter-day"><span class="filter-label">${esc(L(lang, "Dia", "Day"))}</span>
        <input type="date" data-action="day" value="${esc(day)}" max="${esc(model.fixture.demoToday)}" aria-label="${esc(L(lang, "Dia", "Day"))}" />
        <span class="quiet small">${esc(formatLong(day, lang))}</span></div>
      ${teamPicker}
    </div>`;
  }
  return `<div class="filter-bar">${teamPicker}</div>`;
}

function etlBanner(state, model) {
  const lang = state.lang;
  const status = loadStatus(model.fixture.etlRuns ?? null, new Date(`${model.fixture.demoToday}T12:00:00Z`));
  const text = {
    ok: L(lang, `Dados do ERP atualizados em ${status.at}`, `ERP data refreshed on ${status.at}`),
    stale: L(lang, `Dados do ERP de ${status.at}: sem atualização há ${status.hours} h`, `ERP data from ${status.at}: no refresh for ${status.hours} h`),
    failed: L(lang, "A última carga do ERP falhou", "The last ERP load failed"),
    never: L(lang, "Os dados do ERP ainda não foram carregados", "ERP data has not been loaded yet"),
    demo: L(lang, "Demonstração: sem carga do ERP", "Demo: no ERP load"),
  }[status.level];
  return `<p class="etl etl-${status.level}" data-testid="etl-status">${esc(text)}${status.message ? ` <small>${esc(status.message)}</small>` : ""}</p>`;
}

export function renderManagement(state, model) {
  const lang = state.lang;
  const tab = TABS.includes(state.ui.tab) ? state.ui.tab : "summary";
  const body = { summary, promoters, stores, stockouts, prices, coverage, notes, audits }[tab](state, model);
  return `
    <main class="page management" data-testid="dashboard">
      <header class="page-head">
        <div>
          <p class="kicker">${esc(model.user.name)}</p>
          <h2>${esc(t(lang, "dash_title"))}</h2>
          <p class="quiet">${esc(t(lang, "dash_lead"))}</p>
        </div>
      </header>
      ${etlBanner(state, model)}
      <div class="tabs" role="tablist" aria-label="${esc(L(lang, "Seções da gestão", "Desk sections"))}">
        ${TABS.map((key) => `<button type="button" role="tab" id="tab-${key}" data-action="tab" data-tab="${key}" aria-selected="${tab === key}" class="${tab === key ? "is-active" : ""}" data-testid="tab-${key}">${esc(LABELS[key][lang === "pt" ? 0 : 1])}</button>`).join("")}
      </div>
      ${filters(state, model, tab)}
      <div class="tab-body" role="tabpanel" aria-labelledby="tab-${tab}">${body}</div>
    </main>`;
}

// ------------------------------------------------------------------ tabs

function current(state, model) {
  const { kind, from, to } = state.ui.period;
  return periodFor(kind, model.fixture.demoToday, from, to);
}

function summary(state, model) {
  const lang = state.lang;
  const data = biData(state, model);
  const filter = state.ui.team ? { promoterId: state.ui.team } : {};
  const p = current(state, model);
  const now = calcPeriod(data, p.start, p.end, filter);
  const before = calcPeriod(data, p.prevStart, p.prevEnd, filter);
  const rows = billingByStore(model.fixture.invoices, model.fixture.demoToday);
  const scoped = filter.promoterId ? rows.filter((r) => model.fixture.routes.some((route) => route.storeId === r.storeId && route.promoterId === filter.promoterId)) : rows;
  const totals = billingTotals(scoped);
  return `
    <section class="kpis">
      ${kpiCard(L(lang, "Cumprimento do roteiro", "Route compliance"), now.compliance == null ? "—" : `${now.compliance}%`, L(lang, `${now.fulfilled} de ${now.expected} visitas previstas`, `${now.fulfilled} of ${now.expected} planned visits`), delta(lang, now.compliance, before.compliance, " pp"))}
      ${kpiCard(L(lang, "Lojas cobertas", "Stores covered"), `${now.storesCovered}/${now.storesExpected}`, L(lang, "com pelo menos uma visita", "with at least one visit"))}
      ${kpiCard(L(lang, "Tempo médio na loja", "Avg. time in store"), formatDuration(now.avgMinutes), L(lang, "só visitas concluídas", "finished visits only"), delta(lang, now.avgMinutes, before.avgMinutes, " min"))}
      ${kpiCard(L(lang, "Rupturas", "Stock-outs"), String(now.stockouts), L(lang, "eventos no período", "events in the period"), delta(lang, now.stockouts, before.stockouts))}
      ${kpiCard(L(lang, "Fora do roteiro", "Outside the route"), String(now.outside), L(lang, "visitas avulsas ou extras", "ad-hoc or extra visits"))}
    </section>
    <section class="card"><h3>${esc(L(lang, "Visitas por dia", "Visits per day"))}</h3>${dailyChart(lang, now.perDay)}</section>
    <section class="split-cards">
      <article class="card"><h3>${esc(L(lang, "Lojas com visita pendente", "Stores with pending visits"))}</h3>
        ${now.pendingStores.length ? `<ul class="plain">${now.pendingStores.slice(0, 6).map((s) => `<li><span>${esc(s.name)}</span><b>${s.done}/${s.expected}</b></li>`).join("")}</ul>` : `<p class="quiet">${esc(t(lang, "none"))}</p>`}</article>
      <article class="card"><h3>${esc(L(lang, "Faturamento por loja", "Billing by store"))}</h3>
        <p class="quiet small">${esc(L(lang, "Mês fechado contra a média dos 3 meses anteriores.", "Last closed month against the average of the 3 months before."))}</p>
        <div class="billing-total"><b>${esc(formatMoney(totals.lastMonth, lang))}</b>${totals.diffVsAvg != null ? `<span class="delta ${totals.diffVsAvg >= 0 ? "up" : "down"}">${totals.diffVsAvg >= 0 ? "▲" : "▼"} ${Math.abs(totals.diffVsAvg)}%</span>` : ""}</div>
        <ul class="plain">${scoped.slice(0, 5).map((r) => `<li><span>${esc(model.storesById[r.storeId].name)}</span><b>${esc(formatMoney(r.lastMonth, lang))}</b></li>`).join("")}</ul></article>
    </section>`;
}

function promoters(state, model) {
  const lang = state.lang;
  const data = biData(state, model);
  const p = current(state, model);
  const rows = rankPromoters(data, p, state.ui.team ? { promoterId: state.ui.team } : {});
  return `
    <section class="card">
      <h3>${esc(L(lang, "Promotores no período", "Promoters in the period"))}</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>${esc(L(lang, "Promotor", "Promoter"))}</th><th>${esc(L(lang, "Cumprimento", "Compliance"))}</th><th>${esc(L(lang, "Visitas", "Visits"))}</th><th>${esc(L(lang, "Tempo médio", "Avg. time"))}</th><th>${esc(L(lang, "Rupturas", "Stock-outs"))}</th><th>${esc(L(lang, "Fora do roteiro", "Outside"))}</th><th>${esc(L(lang, "Período anterior", "Previous"))}</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td><b>${esc(r.name)}</b><small>${esc(model.peopleById[r.promoterId].routeName || "")}</small></td>
          <td>${bar((r.current.compliance ?? 0) / 100)} <b>${r.current.compliance == null ? "—" : `${r.current.compliance}%`}</b></td>
          <td>${r.current.fulfilled}/${r.current.expected}</td>
          <td>${esc(formatDuration(r.current.avgMinutes))}</td>
          <td>${r.current.stockouts}</td>
          <td>${r.current.outside}</td>
          <td>${r.previous.compliance == null ? "—" : `${r.previous.compliance}%`}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>`;
}

function stores(state, model) {
  const lang = state.lang;
  const data = biData(state, model);
  const filter = state.ui.team ? { promoterId: state.ui.team } : {};
  const p = current(state, model);
  const rows = storeFrequency(data, p, filter, model.fixture.demoToday);
  const statusByStore = new Map(rows.map((r) => [r.storeId, r.status]));
  const week = weeklyAgenda(data, filter, statusByStore);
  const days = L(lang, ["", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"], ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  const scheduleText = (r) => r.schedule.map((s) => `${days[s.weekday]} ${s.shift === "morning" ? L(lang, "manhã", "morning") : L(lang, "tarde", "afternoon")} (${s.order}º)${s.frequency === "biweekly" ? `, ${L(lang, "quinzenal", "biweekly")}` : ""}`).join(" · ");
  return `
    <section class="split-cards">
      <article class="card"><h3>${esc(L(lang, "Situação das lojas", "Store status"))}</h3>${donut(countStatus(rows), lang)}</article>
      <article class="card"><h3>${esc(L(lang, "Agenda semanal do roteiro", "Weekly route"))}</h3>
        <div class="week-grid">${week.map((d) => `<div class="week-day"><h4>${esc(days[d.weekday])}</h4>
          ${["morning", "afternoon"].map((shift) => `<div><small>${esc(t(lang, shift))}</small>${(d[shift]).map((s) => `<span class="mini ${s.status || ""}" title="${esc(s.name)}">${esc(s.name.split(" ").slice(0, 2).join(" "))}${s.biweekly ? " ·2s" : ""}</span>`).join("") || "<em>—</em>"}</div>`).join("")}</div>`).join("")}</div>
      </article>
    </section>
    <section class="card"><h3>${esc(L(lang, "Lojas e frequência", "Stores and frequency"))}</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>${esc(t(lang, "col_store"))}</th><th>${esc(L(lang, "Situação", "Status"))}</th><th>${esc(L(lang, "Última visita", "Last visit"))}</th><th>${esc(L(lang, "Cumprimento", "Compliance"))}</th><th>${esc(L(lang, "Programação", "Schedule"))}</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td><b>${esc(r.name)}</b><small>${esc(model.peopleById[r.promoterId].name)}</small></td>
          <td><span class="status s-${r.status}">${esc(statusText(lang, r.status))}</span></td>
          <td>${r.lastVisit ? esc(formatDay(r.lastVisit, lang)) : "—"}${r.daysWithout != null ? `<small>${esc(L(lang, `${r.daysWithout} dia(s)`, `${r.daysWithout} day(s)`))}</small>` : ""}</td>
          <td>${r.compliance == null ? "—" : `${r.compliance}%`}</td>
          <td class="schedule">${esc(scheduleText(r))}</td></tr>`).join("")}</tbody>
      </table></div></section>`;
}

function stockouts(state, model) {
  const lang = state.lang;
  const data = biData(state, model);
  const p = current(state, model);
  const result = stockoutAnalysis(data, p.start, p.end, state.ui.team ? { promoterId: state.ui.team } : {});
  const max = Math.max(1, ...result.products.map((r) => r.n));
  const reasonName = (id) => (id === "none" ? L(lang, "Sem motivo", "No reason") : t(lang, `reason_${id}`));
  return `
    <section class="kpis">
      ${kpiCard(L(lang, "Rupturas", "Stock-outs"), String(result.total), L(lang, "eventos no período", "events in the period"))}
      ${kpiCard(L(lang, "Lojas afetadas", "Stores affected"), String(result.stores), L(lang, "com ao menos uma ruptura", "with at least one"))}
      ${kpiCard(L(lang, "Produtos", "Products"), String(result.products.length), L(lang, "diferentes em falta", "different products out"))}
    </section>
    <section class="split-cards">
      <article class="card"><h3>${esc(L(lang, "Produtos mais em falta", "Most missing products"))}</h3>
        ${result.products.map((r) => `<div class="bar-row"><span>${esc(productName(model.productsBySku[r.id], lang) || r.id)}<small>${esc(r.reasons.map((x) => `${reasonName(x.id)} ${x.n}`).join(" · "))}</small></span>${bar(r.n / max)}<b>${r.n}</b></div>`).join("") || `<p class="quiet">${esc(t(lang, "none"))}</p>`}</article>
      <article class="card"><h3>${esc(t(lang, "by_reason"))}</h3>
        ${result.reasons.map((r) => `<div class="bar-row"><span>${esc(reasonName(r.id))}</span>${bar(r.n / Math.max(1, result.reasons[0].n))}<b>${r.n}</b></div>`).join("") || `<p class="quiet">${esc(t(lang, "none"))}</p>`}
        <h3 class="sub">${esc(L(lang, "Lojas", "Stores"))}</h3>
        ${result.storesList.slice(0, 6).map((r) => `<div class="bar-row"><span>${esc(r.label)}</span>${bar(r.n / Math.max(1, result.storesList[0].n))}<b>${r.n}</b></div>`).join("")}</article>
    </section>`;
}

function prices(state, model) {
  const lang = state.lang;
  const p = current(state, model);
  const team = state.ui.team || undefined;
  const reports = [...model.fixture.priceReports, ...state.priceReports];
  const rows = priceRows(reports, { from: p.start, to: p.end, promoterId: team });
  const sum = priceSummary(rows);
  const tagText = (tag) => (tag === "too_high" ? L(lang, "Muito alto", "Too high") : tag === "too_low" ? L(lang, "Muito baixo", "Too low") : "—");
  return `
    <section class="kpis">
      ${kpiCard(L(lang, "Divergências", "Divergences"), String(sum.total), L(lang, "lançadas no período", "logged in the period"))}
      ${kpiCard(L(lang, "Muito alto", "Too high"), String(sum.too_high), L(lang, "etiqueta manual", "manual tag"))}
      ${kpiCard(L(lang, "Muito baixo", "Too low"), String(sum.too_low), L(lang, "etiqueta manual", "manual tag"))}
      ${kpiCard(L(lang, "Lojas", "Stores"), String(sum.stores), L(lang, "com preço divergente", "with a divergent price"))}
    </section>
    <section class="card"><h3>${esc(L(lang, "Preços divergentes na gôndola", "Divergent shelf prices"))}</h3>
      <p class="quiet small">${esc(L(lang, "O promotor lança o preço visto na gôndola ao contar o estoque. Ainda não há tabela de preço do ERP para comparar sozinho; a etiqueta é manual.", "The promoter logs the shelf price while counting stock. There is no ERP price list to compare against yet, so the tag is manual."))}</p>
      <div class="table-wrap"><table>
        <thead><tr><th>${esc(L(lang, "Data", "Date"))}</th><th>${esc(t(lang, "col_store"))}</th><th>${esc(L(lang, "Produto", "Product"))}</th><th>${esc(L(lang, "Preço", "Price"))}</th><th>${esc(L(lang, "Etiqueta", "Tag"))}</th><th>${esc(L(lang, "Observação", "Note"))}</th><th>${esc(L(lang, "Promotor", "Promoter"))}</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(formatDay(r.date, lang))}</td><td>${esc(model.storesById[r.storeId]?.name || r.storeId)}</td><td>${esc(productName(model.productsBySku[r.sku], lang) || r.sku)}</td><td><b>${esc(formatReais(r.price, lang))}</b></td><td>${r.tag ? `<span class="status s-${r.tag === "too_high" ? "never" : "late"}">${esc(tagText(r.tag))}</span>` : "—"}</td><td>${esc(r.note || "")}</td><td>${esc((model.peopleById[r.promoterId]?.name || "").split(" ")[0])}</td></tr>`).join("") || `<tr><td colspan="7" class="quiet">${esc(t(lang, "none"))}</td></tr>`}</tbody>
      </table></div></section>`;
}

function coverage(state, model) {
  const lang = state.lang;
  const day = state.ui.day || model.fixture.demoToday;
  const data = biData(state, model);
  const filter = state.ui.team ? { promoterId: state.ui.team } : {};
  const rows = dayCoverage(data, state.adhoc, state.visits, day, filter);
  const sequence = daySequence(data, day, filter);
  const byPromoter = new Map();
  for (const row of rows) byPromoter.set(row.stop.promoterId, [...(byPromoter.get(row.stop.promoterId) ?? []), row]);
  const stateText = { pending: L(lang, "pendente", "pending"), in_progress: L(lang, "em andamento", "in progress"), done: L(lang, "concluída", "done") };
  const groups = [...byPromoter].map(([promoterId, list]) => {
    const person = model.peopleById[promoterId];
    const done = list.filter((r) => storeState(r.visit) === "done").length;
    const visits = list.map((r) => r.visit).filter(Boolean);
    const minutes = visits.filter((v) => v.checkoutAt).map((v) => v.durationMin ?? minutesBetween(v.checkinAt, v.checkoutAt)).filter((m) => m != null);
    const avg = minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null;
    const seq = sequence.find((s) => s.promoterId === promoterId);
    return `
      <section class="card">
        <header class="group-head"><h3>${esc(person.name)}</h3>
          <span class="quiet small">${esc(L(lang, `${done} de ${list.length} lojas · tempo médio ${formatDuration(avg)}`, `${done} of ${list.length} stores · avg. ${formatDuration(avg)}`))}${seq?.inOrder === false ? ` · <b class="warn-text">${esc(L(lang, "fora da ordem planejada", "out of planned order"))}</b>` : seq?.inOrder ? ` · ${esc(L(lang, "na ordem planejada", "in planned order"))}` : ""}</span></header>
        <ul class="coverage-list">${list.map((r) => {
          const store = model.storesById[r.stop.storeId];
          const visit = r.visit;
          const geo = visit?.checkinAt ? assessVisit({ checkin: visit.checkin, checkout: visit.checkoutAt ? visit.checkout : undefined, store }) : null;
          const far = geo?.alert;
          const worst = geo ? Math.max(geo.arrival.meters ?? 0, geo.departure?.meters ?? 0) : 0;
          const geoBadge = !geo ? ""
            : far ? `<span class="status s-never" title="${esc(L(lang, "Chegada ou saída longe da loja cadastrada", "Arrival or departure far from the registered store"))}">⚠ ${esc(geo.arrival.state === "far" ? L(lang, "chegada", "arrival") : L(lang, "saída", "departure"))} ${esc(L(lang, "a", "at"))} ${esc(formatMeters(worst, lang))}</span>`
            : geo.arrival.state === "no_gps" ? `<span class="status s-late">${esc(L(lang, "sem GPS", "no GPS"))}</span>`
            : `<span class="geo-ok">${esc(L(lang, `a ${formatMeters(geo.arrival.meters, lang)} da loja`, `${formatMeters(geo.arrival.meters, lang)} from the store`))}</span>`;
          return `<li class="${far ? "geo-far" : ""}">
            <span class="cov-name"><b>${esc(store.name)}</b>${r.stop.adhoc ? ` <i class="chip chip-info">${esc(L(lang, "avulsa", "ad-hoc"))}</i>` : r.planned ? "" : ` <i class="chip chip-warn">${esc(L(lang, "fora do roteiro", "outside route"))}</i>`}
              <small>${esc(stateText[storeState(visit)])}${visit?.checkinAt ? ` · ${esc(clockTime(visit.checkinAt))}–${esc(clockTime(visit.checkoutAt))}${visit.checkoutAt ? ` · ${esc(formatDuration(visit.durationMin ?? minutesBetween(visit.checkinAt, visit.checkoutAt)))}` : ` · ${esc(L(lang, "em curso", "ongoing"))}`}` : ""} ${geoBadge}</small></span>
            ${visit?.checkinAt ? `<button type="button" class="pin-btn ${far ? "is-far" : ""}" data-action="open-map" data-stop="${esc(r.stop.id)}" aria-label="${esc(L(lang, `Mapa do ponto batido em ${store.name}`, `Map of the check-in at ${store.name}`))}" title="${esc(L(lang, "Ver no mapa onde bateu a chegada e a saída", "See on the map where arrival and departure were recorded"))}" data-testid="pin-${esc(r.stop.storeId)}"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg></button>` : `<span class="pin-empty" aria-hidden="true"></span>`}
          </li>`;
        }).join("")}</ul>
      </section>`;
  }).join("");
  return groups || `<section class="card"><p class="quiet">${esc(L(lang, "Nenhuma visita prevista para este dia.", "No visits planned for this day."))}</p></section>`;
}

function notes(state, model) {
  const lang = state.lang;
  const day = state.ui.day || model.fixture.demoToday;
  const team = state.ui.team || "";
  const all = [...model.fixture.voiceNotes, ...state.notes].filter((n) => n.date === day && (!team || n.promoterId === team));
  const reasonOf = (n) => model.fixture.stockouts.find((s) => s.storeId === n.storeId && s.sku === n.sku && s.date === n.date)?.reason
    ?? Object.values(state.drafts).flatMap((d) => d.stockouts).find((s) => s.noteId === n.id)?.reason;
  return `
    <section class="card"><h3>${esc(L(lang, "Rupturas do dia com áudio", "Stock-outs of the day with audio"))}</h3>
      <p class="quiet small">${esc(L(lang, "Áudio gravado pelo promotor ao registrar a ruptura. A transcrição vem do servidor quando um provedor está configurado; a demonstração não envia o áudio a ninguém.", "Audio the promoter recorded with the stock-out. The transcript comes from the server when a provider is configured; the demo sends the audio nowhere."))}</p>
      ${all.length ? `<ul class="notes-list">${all.map((n) => {
        const reason = reasonOf(n);
        return `<li>
          <div><b>${esc(model.storesById[n.storeId]?.name || n.storeId)}</b> · ${esc(productName(model.productsBySku[n.sku], lang) || n.sku)}
            ${reason ? `<span class="chip chip-alert">${esc(t(lang, `reason_${reason}`))}</span>` : ""}
            <small>${esc((model.peopleById[n.promoterId]?.name || "").split(" ")[0])} · ${esc(formatSeconds(n.seconds))}</small></div>
          <div class="note-actions"><button type="button" class="chip" data-action="play-note" data-note="${esc(n.id)}">▶ ${esc(L(lang, "Ouvir", "Play"))}</button>
            ${n.transcript == null ? `<button type="button" class="chip" data-action="transcribe" data-note="${esc(n.id)}">${esc(L(lang, "Transcrever", "Transcribe"))}</button>` : ""}</div>
          ${n.transcript ? `<blockquote>${esc(n.transcript)}</blockquote>` : n.notice ? `<p class="note warn">${esc(n.notice === "not_configured" ? L(lang, "Transcrição não configurada no servidor.", "Transcription is not configured on the server.") : n.notice)}</p>` : ""}
        </li>`;
      }).join("")}</ul>` : `<p class="quiet">${esc(L(lang, "Nenhum áudio neste dia.", "No audio on this day."))}</p>`}
    </section>`;
}

function audits(state, model) {
  const lang = state.lang;
  const team = state.ui.team || "";
  const list = [...state.audits].filter((a) => !team || a.promoterId === team).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const scores = list.map((a) => presentAudit(a, lang).executionScore);
  const avg = scores.length ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length) : 0;
  const ranking = model.agenda.filter((s) => !team || s.promoterId === team).sort((a, b) => b.score - a.score);
  return `
    <section class="kpis">
      ${kpiCard(t(lang, "kpi_exec"), String(avg), t(lang, "kpi_exec_hint"))}
      ${kpiCard(L(lang, "Laudos", "Reports"), String(list.length), L(lang, "no arquivo", "on file"))}
    </section>
    <section class="card"><h3>${esc(t(lang, "ranking"))}</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>${esc(t(lang, "col_store"))}</th><th>${esc(t(lang, "col_who"))}</th><th>${esc(t(lang, "col_score"))}</th><th>${esc(t(lang, "col_exec"))}</th><th>${esc(t(lang, "col_so"))}</th><th>${esc(t(lang, "col_abc"))}</th></tr></thead>
        <tbody>${ranking.map((stop) => {
          const store = model.storesById[stop.storeId];
          const previous = [...state.audits].reverse().find((a) => a.storeId === stop.storeId);
          return `<tr><td><a href="#/visit/${esc(stop.id)}">${esc(store.name)}</a><small>${esc(store.city)}</small></td><td>${esc(model.peopleById[stop.promoterId].name.split(" ")[0])}</td><td><b class="tone-text-${scoreTone(stop.score)}">${stop.score.toFixed(1)}</b></td><td>${previous ? presentAudit(previous, lang).executionScore : "—"}</td><td>${stop.stockoutEvents14d}</td><td>${esc(store.abc)}${store.keyAccount ? ` · ${esc(t(lang, "key_yes"))}` : ""}</td></tr>`;
        }).join("")}</tbody>
      </table></div></section>
    <section><h3>${esc(t(lang, "reports"))}</h3>
      <div class="reports">${list.map((record) => {
        const audit = presentAudit(record, lang);
        const store = model.storesById[record.storeId];
        return `<article class="card report"><div class="exec small"><strong>${audit.executionScore}</strong><span>${esc(t(lang, "execution"))}</span></div><div><b>${esc(store?.name || record.storeId)}</b><p>${esc(audit.summary || "")}</p></div></article>`;
      }).join("")}</div></section>`;
}

