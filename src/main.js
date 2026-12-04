import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./styles.css";
import { DEFAULT_DAILY_QUOTA, deviceAudit, requestAudit, requestTranscript } from "./api.js";
import { applyBatch, batchIssues } from "../shared/stockout-batch.js";
import { acceptsTyped, pieceFactorKg, quantityToStore } from "../shared/weight.js";
import { maskReais, normalizeNote, normalizeTag } from "../shared/price.js";
import { assessPoint } from "../shared/geo.js";
import { pickAudioMime } from "../shared/audio.js";
import { validateNewPassword, looksLikeEmail } from "../shared/password.js";
import { minutesBetween, otherOpenVisit } from "../shared/visits.js";
import { toneDataUrl } from "../shared/audio.js";
import { adhocStop, addToBatch } from "./promoter.js";
import { nextAdhocOrder } from "../shared/adhoc.js";
import { TABS } from "./manage.js";
import { shelfDataUrl } from "./shelf.js";
import { derive } from "./model.js";
import { demoNow, demoPosition, draftFor } from "./render.js";
import { renderApp } from "./render.js";
import { boot, clearState, writeState } from "./state.js";
import { handleDeliveryChange, handleDeliveryClick, handleDeliveryDrop, renderSharedRoute, sharedRouteUrl } from "./delivery.js";

const app = document.querySelector("#app");
const state = await boot();
let model = derive(state);

function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
  if (parts[0] === "agenda") return { name: "agenda" };
  if (parts[0] === "visit" && parts[1]) return { name: "visit", stopId: decodeURIComponent(parts[1]) };
  if (parts[0] === "dashboard") return { name: "dashboard" };
  if (parts[0] === "delivery") return { name: "delivery" };
  if (parts[0] === "forgot") return { name: "forgot" };
  if (parts[0] === "set-password") return { name: "set-password" };
  if (parts[0] === "r" && parts[1]) return { name: "shared", code: parts[1], print: parts[2] === "print" };
  return { name: "login" };
}

function applyTheme() {
  const dark = state.theme === "dark" || (!state.theme && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (!state.theme) state.theme = dark ? "dark" : "light";
}

function homeHash(user) {
  return user?.role === "manager" ? "#/dashboard" : "#/agenda";
}

function draw() {
  model = derive(state);
  document.documentElement.lang = state.lang === "pt" ? "pt-BR" : "en";
  applyTheme();
  let current = route();
  if (current.name === "shared") {
    app.innerHTML = renderSharedRoute(state.lang, current.code);
    if (current.print) setTimeout(() => window.print(), 400);
    return;
  }
  if (current.name === "forgot" || current.name === "set-password") {
    app.innerHTML = renderApp(state, model, current);
    return;
  }
  if (model.user && current.name === "login") {
    location.hash = homeHash(model.user);
    return;
  }
  if (model.user?.role === "promoter" && (current.name === "dashboard" || current.name === "delivery")) {
    location.hash = "#/agenda";
    return;
  }
  app.innerHTML = renderApp(state, model, current);
  const dialog = app.querySelector("[role=dialog] button");
  if (dialog && state.ui.scoreStopId) dialog.focus();
}

async function save() {
  try {
    await writeState(state);
  } catch {
    /* private mode can refuse IndexedDB; the session still works */
  }
}

function stopById(id) {
  return model.agenda.find((stop) => stop.id === id) || null;
}

function currentStop() {
  const current = route();
  return current.name === "visit" ? stopById(current.stopId) : null;
}

function ensureDraft(stop) {
  if (!state.drafts[stop.id]) state.drafts[stop.id] = draftFor(state, model, stop);
  return state.drafts[stop.id];
}

const today = () => model.fixture.demoToday;
const visitFor = (stopId) => state.visits.find((v) => v.stopId === stopId) || null;
const asPoint = (p) => ({ lat: p.lat, lng: p.lng, accuracyM: p.accuracyM ?? null });

/** Arrival. Refuses when the promoter has another open visit; returns false then. */
function openVisit(stop, point, auto = false) {
  const existing = visitFor(stop.id);
  if (existing?.checkinAt) return true;
  const other = otherOpenVisit(state.visits, stop.promoterId, stop.id);
  if (other) {
    state.ui.notice = `open:${model.storesById[other.storeId].name}`;
    return false;
  }
  const fields = {
    status: "open",
    checkinAt: point?.at || demoNow(today()),
    checkoutAt: null,
    durationMin: null,
    noGps: !point,
    checkin: point ? asPoint(point) : null,
    checkout: null,
    ...(auto ? { checkinAuto: true } : {}),
  };
  if (existing) Object.assign(existing, fields);
  else state.visits.push({ id: `vis_${stop.id}`, stopId: stop.id, storeId: stop.storeId, promoterId: stop.promoterId, date: stop.date, ...fields });
  return true;
}

/** Stock, a stock-out or a photo saved with no check-in yet: the arrival becomes that first record. */
function touch(stop) {
  if (model.user?.role !== "promoter" || model.user.id !== stop.promoterId) return;
  if (visitFor(stop.id)?.checkinAt) return;
  if (otherOpenVisit(state.visits, stop.promoterId, stop.id)) return;
  openVisit(stop, null, true);
}

function auditPayload(stop, draft) {
  const store = model.storesById[stop.storeId];
  const seller = model.peopleById[store.sellerId];
  const manager = model.fixture.people.find((person) => person.role === "manager");
  return {
    storeId: store.id,
    storeName: store.name,
    visitId: `draft:${stop.id}`,
    locale: state.lang,
    products: model.fixture.products,
    counts: draft.counts,
    stockouts: draft.stockouts,
    keyAccount: store.keyAccount,
    lot: stop.lot,
    recipients: [manager.email, seller.email],
    photoDataUrl: draft.photos.before || draft.photos.after || "",
  };
}

function rememberAudit(stop, audit, servedBy, quota) {
  const payload = auditPayload(stop, ensureDraft(stop));
  const { photoDataUrl, ...input } = payload;
  state.audits.push({
    id: `aud_${stop.id}_${state.audits.length + 1}`,
    storeId: stop.storeId,
    visitId: `draft:${stop.id}`,
    promoterId: stop.promoterId,
    sellerId: model.storesById[stop.storeId].sellerId,
    createdAt: new Date().toISOString(),
    servedBy,
    synced: servedBy === "server",
    source: audit.source,
    model: audit.model,
    photoReceived: Boolean(photoDataUrl),
    input,
  });
  if (quota) state.ui.quota = quota;
}

async function runAudit(stop) {
  const draft = ensureDraft(stop);
  if (!visitFor(stop.id)?.checkinAt) {
    state.ui.notice = "checkin";
    draw();
    return;
  }
  state.ui.busy = true;
  state.ui.notice = "";
  draw();
  const payload = auditPayload(stop, draft);
  const result = await requestAudit(payload, `demo.${state.userId}`);
  state.ui.busy = false;
  if (result.error === "quota") {
    state.ui.notice = "quota";
    state.ui.quota = result.quota;
    draw();
    await save();
    return;
  }
  if (result.error) {
    state.ui.notice = result.error;
    draw();
    return;
  }
  if (result.offline) {
    if (state.deviceQuotaUsed >= DEFAULT_DAILY_QUOTA) {
      state.ui.notice = "quota";
      draw();
      return;
    }
    const local = deviceAudit(payload);
    state.deviceQuotaUsed += 1;
    state.ui.quota = {
      remaining: DEFAULT_DAILY_QUOTA - state.deviceQuotaUsed,
      limit: DEFAULT_DAILY_QUOTA,
    };
    rememberAudit(stop, local.audit, "device", state.ui.quota);
  } else {
    rememberAudit(stop, result.audit, "server", result.quota);
  }
  await save();
  draw();
}

let recorder = null;

function startRecording(sku) {
  navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
    const mime = pickAudioMime((type) => MediaRecorder.isTypeSupported(type));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    const started = Date.now();
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" });
      const reader = new FileReader();
      reader.onload = async () => {
        const item = state.ui.batch.find((row) => row.sku === sku);
        const stop = currentStop();
        if (item && stop) {
          const note = { id: `note_${Date.now()}`, date: today(), storeId: stop.storeId, promoterId: stop.promoterId, sku, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), dataUrl: reader.result, transcript: null };
          state.notes.push(note);
          item.noteId = note.id;
        }
        state.ui.recording = null;
        await save();
        draw();
      };
      reader.readAsDataURL(blob);
    };
    recorder = rec;
    rec.start();
    state.ui.recording = sku;
    draw();
  }).catch(() => {
    state.ui.notice = "mic";
    draw();
  });
}

function playNote(id) {
  const note = state.notes.find((n) => n.id === id) || model.fixture.voiceNotes.find((n) => n.id === id);
  if (!note) return;
  const audio = new Audio(note.dataUrl || toneDataUrl(note.seconds));
  audio.play().catch(() => {});
}

/** Click handlers of the field blocks and the manager desk. Returns true when it handled the action. */
async function handleFieldClick(el, action, event) {
  const stop = el.dataset.id ? stopById(el.dataset.id) : currentStop();
  const persist = async () => {
    await save();
    draw();
    return true;
  };
  switch (action) {
    case "theme":
      state.theme = state.theme === "dark" ? "light" : "dark";
      return persist();
    case "tab":
      if (TABS.includes(el.dataset.tab)) state.ui.tab = el.dataset.tab;
      draw();
      return true;
    case "period":
      state.ui.period = { kind: el.dataset.kind, from: state.ui.period.from, to: state.ui.period.to };
      draw();
      return true;
    case "open-map":
      state.ui.mapStopId = el.dataset.stop;
      draw();
      return true;
    case "map-close":
      state.ui.mapStopId = null;
      draw();
      return true;
    case "play-note":
      playNote(el.dataset.note);
      return true;
    case "transcribe": {
      const note = state.notes.find((n) => n.id === el.dataset.note);
      if (!note) {
        const seeded = model.fixture.voiceNotes.find((n) => n.id === el.dataset.note);
        if (seeded) state.ui.syncNote = "";
        return true;
      }
      const result = await requestTranscript(note.dataUrl, `demo.${state.userId}`);
      note.transcript = result.transcript;
      note.notice = result.notice;
      return persist();
    }
    case "price-toggle":
      state.ui.priceOpen = { ...(state.ui.priceOpen || {}), [`${el.dataset.id}|${el.dataset.sku}`]: true };
      draw();
      return true;
    case "price-tag": {
      if (!stop) return true;
      const draft = ensureDraft(stop);
      const entry = (draft.prices[el.dataset.sku] ||= {});
      entry.tag = entry.tag === el.dataset.tag ? null : normalizeTag(el.dataset.tag);
      touch(stop);
      return persist();
    }
    case "show-all":
      state.ui.showAll = !state.ui.showAll;
      draw();
      return true;
    case "batch-add":
      state.ui.batch = addToBatch(state.ui.batch, { sku: el.dataset.sku });
      draw();
      return true;
    case "batch-drop":
      state.ui.batch = state.ui.batch.filter((row) => row.sku !== el.dataset.sku);
      draw();
      return true;
    case "batch-reason": {
      const item = state.ui.batch.find((row) => row.sku === el.dataset.sku);
      if (item) item.reason = item.reason === el.dataset.reason ? "" : el.dataset.reason;
      draw();
      return true;
    }
    case "batch-register": {
      if (!stop || batchIssues(state.ui.batch).length) return true;
      const draft = applyBatch(ensureDraft(stop), state.ui.batch);
      state.drafts[stop.id] = draft;
      state.ui.batch = [];
      touch(stop);
      return persist();
    }
    case "rec-start":
      if (typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia) startRecording(el.dataset.sku);
      return true;
    case "rec-stop":
      recorder?.stop();
      return true;
    case "note-demo": {
      const item = state.ui.batch.find((row) => row.sku === el.dataset.sku);
      const current = currentStop();
      if (!item || !current) return true;
      const seconds = 3;
      const note = { id: `note_${Date.now()}`, date: today(), storeId: current.storeId, promoterId: current.promoterId, sku: item.sku, seconds, dataUrl: toneDataUrl(seconds), transcript: null };
      state.notes.push(note);
      item.noteId = note.id;
      return persist();
    }
    case "drop-note": {
      const item = state.ui.batch.find((row) => row.sku === el.dataset.sku);
      if (item?.noteId) {
        state.notes = state.notes.filter((n) => n.id !== item.noteId);
        delete item.noteId;
      }
      draw();
      return true;
    }
    case "adhoc-open":
      Object.assign(state.ui, { adhocOpen: true, adhocTerm: "", adhocPick: null, adhocError: "" });
      draw();
      return true;
    case "adhoc-close":
      state.ui.adhocOpen = false;
      draw();
      return true;
    case "adhoc-pick":
      state.ui.adhocPick = el.dataset.store;
      draw();
      return true;
    case "adhoc-shift":
      state.ui.adhocShift = el.dataset.shift;
      state.ui.adhocAfter = "";
      draw();
      return true;
    case "adhoc-position":
      state.ui.adhocPosition = el.dataset.position;
      draw();
      return true;
    case "adhoc-save": {
      const store = model.storesById[state.ui.adhocPick];
      if (!store || model.user.role !== "promoter") return true;
      try {
        const mine = state.adhoc.filter((s) => s.date === today() && s.promoterId === model.user.id);
        const stopRow = adhocStop({
          date: today(), promoterId: model.user.id, store, shift: state.ui.adhocShift, position: state.ui.adhocPosition,
          afterId: state.ui.adhocAfter, order: nextAdhocOrder(mine), addedBy: model.user.id,
        });
        if (state.adhoc.some((s) => s.id === stopRow.id)) throw new Error("dup");
        state.adhoc.push(stopRow);
        state.ui.adhocOpen = false;
        state.ui.adhocError = "";
      } catch (error) {
        state.ui.adhocError = { after: state.lang === "pt" ? "Escolha depois de qual loja." : "Choose which store it follows.", dup: state.lang === "pt" ? "Esta loja já está na agenda de hoje." : "This store is already on today's agenda." }[error.message] || String(error.message);
        draw();
        return true;
      }
      return persist();
    }
    default:
      void event;
      return false;
  }
}

document.body.addEventListener("click", async (event) => {
  const el = event.target.closest("[data-action]");
  if (!el || el.disabled) return;
  const action = el.dataset.action;
  if (action === "noop") {
    event.stopPropagation();
    return;
  }
  if (action === "print") {
    window.print();
    return;
  }
  if (action === "dl-share" || action === "dl-pdf") {
    const plan = Number(el.dataset.plan);
    if (action === "dl-pdf") {
      const url = sharedRouteUrl(state, model, plan, true);
      if (url) window.open(url, "_blank", "noopener");
      return;
    }
    const url = sharedRouteUrl(state, model, plan);
    if (!url) return;
    state.ui.deliveryLinks = { ...(state.ui.deliveryLinks || {}), [plan]: url };
    draw();
    try {
      if (navigator.share) await navigator.share({ title: "Rota de entrega", url });
      else await navigator.clipboard?.writeText(url);
    } catch {
      /* cancelled or no clipboard: the link stays on screen */
    }
    return;
  }
  if (handleDeliveryClick(el, state, model)) {
    await save();
    draw();
    return;
  }
  if (action === "lang") {
    state.lang = el.dataset.lang;
    await save();
    draw();
    return;
  }
  if (action === "login") {
    state.userId = el.dataset.user;
    await save();
    location.hash = homeHash(model.peopleById?.[el.dataset.user] || derive(state).user);
    draw();
    return;
  }
  if (action === "reset") {
    await clearState();
    location.href = location.pathname;
    return;
  }
  if (action === "install" && state.ui.installPrompt) {
    state.ui.installPrompt.prompt();
    return;
  }
  if (action === "open-stop") {
    location.hash = `#/visit/${encodeURIComponent(el.dataset.id)}`;
    return;
  }
  if (action === "open-score") {
    event.stopPropagation();
    state.ui.scoreStopId = el.dataset.id;
    draw();
    return;
  }
  if (action === "close-score") {
    state.ui.scoreStopId = null;
    draw();
    return;
  }
  if (action === "checkin-demo") {
    const stop = stopById(el.dataset.id);
    if (!stop) return;
    const draft = ensureDraft(stop);
    const point = demoPosition(model.storesById[stop.storeId], today());
    if (openVisit(stop, point)) {
      draft.checkin = point;
      state.ui.notice = "";
    }
    state.ui.geo = "";
    await save();
    draw();
    return;
  }
  if (action === "checkin-device") {
    const stop = stopById(el.dataset.id);
    if (!stop || !navigator.geolocation) {
      state.ui.geo = "denied";
      draw();
      return;
    }
    state.ui.geo = "wait";
    draw();
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const store = model.storesById[stop.storeId];
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracyM: Math.round(position.coords.accuracy),
          at: demoNow(today()),
          source: "device",
        };
        // The point is always recorded; a far one raises an alert on the manager's map instead of blocking the promoter.
        point.distanceM = assessPoint(point, store).meters;
        const draft = ensureDraft(stop);
        if (openVisit(stop, point)) {
          draft.checkin = point;
          state.ui.notice = "";
        }
        state.ui.geo = "";
        await save();
        draw();
      },
      () => {
        state.ui.geo = "denied";
        draw();
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
    return;
  }
  if (action === "bump") {
    const stop = stopById(el.dataset.id);
    if (!stop) return;
    const draft = ensureDraft(stop);
    const count = draft.counts.find((row) => row.sku === el.dataset.sku);
    if (!count) return;
    const cap = el.dataset.field === "facings" ? 24 : 99;
    count[el.dataset.field] = Math.min(cap, Math.max(0, count[el.dataset.field] + Number(el.dataset.delta)));
    touch(stop);
    await save();
    draw();
    return;
  }
  if (action === "sample-photo") {
    const stop = currentStop();
    if (!stop) return;
    const draft = ensureDraft(stop);
    draft.photos[el.dataset.kind] = shelfDataUrl(draft.counts, model.productsBySku);
    touch(stop);
    await save();
    draw();
    return;
  }
  if (action === "run-audit") {
    const stop = currentStop();
    if (stop) await runAudit(stop);
    return;
  }
  if (action === "complete") {
    const stop = stopById(el.dataset.id);
    if (!stop) return;
    const visit = visitFor(stop.id);
    if (!visit?.checkinAt) {
      state.ui.notice = "checkin";
      draw();
      return;
    }
    if (!state.audits.some((audit) => audit.visitId === `draft:${stop.id}`)) {
      state.ui.notice = "audit";
      draw();
      return;
    }
    // Check-out: the departure is a second point near the store, and the visit closes.
    const store = model.storesById[stop.storeId];
    const out = { ...demoPosition(store, today()), lat: store.lat - 0.00006, lng: store.lng + 0.00004 };
    let leftAt = out.at;
    if (leftAt <= visit.checkinAt) leftAt = new Date(Date.parse(visit.checkinAt) + 5 * 60000).toISOString().replace(/\.\d+Z$/, "Z");
    Object.assign(visit, { status: "completed", checkoutAt: leftAt, checkout: asPoint(out), durationMin: minutesBetween(visit.checkinAt, leftAt) });
    state.ui.notice = "";
    await save();
    draw();
    return;
  }
  if (await handleFieldClick(el, action, event)) return;
  if (action === "sync") {
    const pending = state.audits.filter((audit) => audit.servedBy === "device" && !audit.synced);
    if (!pending.length) {
      state.ui.syncNote = "empty";
      draw();
      return;
    }
    for (const audit of pending) {
      const result = await requestAudit({ ...audit.input, locale: state.lang }, `demo.${state.userId}`);
      if (result.offline) {
        state.ui.syncNote = "offline";
        draw();
        return;
      }
      if (result.error) {
        state.ui.syncNote = `err:${result.error}`;
        draw();
        return;
      }
      audit.synced = true;
      audit.servedBy = "server";
      if (result.quota) state.ui.quota = result.quota;
    }
    state.ui.syncNote = "done";
    await save();
    draw();
  }
});

document.body.addEventListener("change", async (event) => {
  const target = event.target;
  if (handleDeliveryChange(target, state, model)) {
    await save();
    draw();
    return;
  }
  if (target.dataset.action === "promoter") {
    state.ui.promoterId = target.value;
    draw();
    return;
  }
  if (await handleFieldChange(target)) return;
  if (target.dataset.action !== "photo") return;
  const file = target.files?.[0];
  const stop = currentStop();
  if (!file || !stop) return;
  if (file.size > 900_000) {
    state.ui.notice = "photo";
    draw();
    return;
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const draft = ensureDraft(stop);
  draft.photos[target.dataset.kind] = dataUrl;
  state.ui.notice = "";
  await save();
  draw();
});

/** Typed fields commit on change (blur or Enter) so a redraw never steals focus mid-typing. */
async function handleFieldChange(target) {
  const action = target.dataset.action;
  const stop = target.dataset.id ? stopById(target.dataset.id) : currentStop();
  const persist = async () => {
    await save();
    draw();
    return true;
  };
  switch (action) {
    case "team":
      state.ui.team = target.value;
      draw();
      return true;
    case "period-from":
    case "period-to": {
      const key = action === "period-from" ? "from" : "to";
      const p = state.ui.period;
      const next = { ...p, kind: "custom", [key]: target.value || null };
      next.from ||= next.to;
      next.to ||= next.from;
      state.ui.period = next;
      draw();
      return true;
    }
    case "day":
      state.ui.day = target.value || null;
      draw();
      return true;
    case "adhoc-after":
      state.ui.adhocAfter = target.value;
      draw();
      return true;
    case "qty": {
      if (!stop) return true;
      const draft = ensureDraft(stop);
      const count = draft.counts.find((row) => row.sku === target.dataset.sku);
      if (!count) return true;
      const factor = pieceFactorKg(model.productsBySku[count.sku]);
      if (!acceptsTyped(target.value)) return persist();
      const stored = quantityToStore(target.value, factor);
      count.onHand = stored == null ? 0 : Math.min(stored, 9999);
      touch(stop);
      return persist();
    }
    case "price": {
      if (!stop) return true;
      const draft = ensureDraft(stop);
      const entry = (draft.prices[target.dataset.sku] ||= {});
      entry.price = maskReais(target.value, state.lang).value;
      touch(stop);
      return persist();
    }
    case "price-note": {
      if (!stop) return true;
      const draft = ensureDraft(stop);
      const entry = (draft.prices[target.dataset.sku] ||= {});
      entry.note = normalizeNote(target.value);
      return persist();
    }
    default:
      return false;
  }
}

document.body.addEventListener("input", (event) => {
  const target = event.target;
  if (target.dataset?.action !== "adhoc-term") return;
  state.ui.adhocTerm = target.value;
  const pos = target.selectionStart;
  draw();
  const again = app.querySelector("[data-action=adhoc-term]");
  again?.focus();
  again?.setSelectionRange(pos, pos);
});

document.body.addEventListener("submit", (event) => {
  const form = event.target.closest?.("form[data-form]");
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  state.ui.authError = "";
  if (form.dataset.form === "forgot") {
    if (!looksLikeEmail(data.get("email"))) state.ui.authError = "email";
    else state.ui.authNotice = "forgot";
  } else if (form.dataset.form === "set-password") {
    const problem = validateNewPassword(String(data.get("password") || ""), String(data.get("confirm") || ""));
    if (problem) state.ui.authError = problem;
    else state.ui.authNotice = "password-set";
  }
  draw();
});

let dragging = null;
document.body.addEventListener("dragstart", (event) => {
  dragging = event.target.closest?.(".order-list li") || null;
  if (dragging) event.dataTransfer.effectAllowed = "move";
});
document.body.addEventListener("dragover", (event) => {
  if (dragging && event.target.closest?.(".order-list li")) event.preventDefault();
});
document.body.addEventListener("drop", async (event) => {
  const target = event.target.closest?.(".order-list li");
  if (!dragging || !target) return;
  event.preventDefault();
  if (handleDeliveryDrop(dragging, target, state, model)) {
    await save();
    draw();
  }
  dragging = null;
});

window.addEventListener("hashchange", () => {
  state.ui.notice = "";
  state.ui.authError = "";
  if (!/^#\/login/.test(location.hash)) state.ui.authNotice = "";
  state.ui.mapStopId = null;
  state.ui.batch = [];
  state.ui.scoreStopId = null;
  draw();
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && (state.ui.scoreStopId || state.ui.mapStopId || state.ui.adhocOpen)) {
    Object.assign(state.ui, { scoreStopId: null, mapStopId: null, adhocOpen: false });
    draw();
  }
});

window.addEventListener("resize", () => {
  const wide = window.matchMedia("(min-width: 980px)").matches;
  if (wide !== state.ui.wide) {
    state.ui.wide = wide;
    draw();
  }
});

window.addEventListener("online", () => {
  state.ui.online = true;
  draw();
});
window.addEventListener("offline", () => {
  state.ui.online = false;
  draw();
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.ui.installPrompt = event;
  draw();
});

if (model.user && (location.hash === "" || location.hash === "#/" || location.hash === "#/login")) {
  location.hash = homeHash(model.user);
}
draw();
