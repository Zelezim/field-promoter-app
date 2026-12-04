import assert from "node:assert/strict";
import test from "node:test";
import { audioExtension, baseMime, formatSeconds, pickAudioMime, toneDataUrl } from "../shared/audio.js";
import { loadStatus, stamp } from "../shared/etl-status.js";
import { classifyLinkError, cleanAuthUrl, inspectAuthUrl, looksLikeEmail, validateNewPassword } from "../shared/password.js";
import { isManagement, roleTitle } from "../shared/roles.js";
import { evaluateRedeliveries, isActiveRedelivery, newRedelivery, parseOrderNumbers } from "../shared/redelivery.js";

test("role title: the job title wins, otherwise one name per role", () => {
  assert.equal(roleTitle("manager", "Route analyst", "en"), "Route analyst");
  assert.equal(roleTitle("manager", "  Analista   de rota ", "pt"), "Analista de rota");
  assert.equal(roleTitle("manager", null, "en"), "Route manager");
  assert.equal(roleTitle("promoter", "", "pt"), "Promotor de vendas");
  assert.equal(roleTitle("driver", null, "en"), "Driver");
  assert.equal(roleTitle(null, null, "pt"), "Colaborador");
  assert.equal(isManagement("manager"), true);
  assert.equal(isManagement("promoter"), false);
});

test("audio mime preference and extensions", () => {
  assert.equal(pickAudioMime((t) => t === "audio/webm"), "audio/webm");
  assert.equal(pickAudioMime(() => false), "");
  assert.equal(baseMime("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(audioExtension("audio/mp4"), "m4a");
  assert.equal(audioExtension("audio/ogg;codecs=opus"), "ogg");
  assert.equal(audioExtension("whatever"), "webm");
  assert.equal(formatSeconds(9), "0:09");
  assert.equal(formatSeconds(71), "1:11");
  assert.match(toneDataUrl(0.1), /^data:audio\/wav;base64,UklGR/);
});

test("ETL status: never, ok, stale, failed after ok, demo", () => {
  const now = new Date("2026-11-19T12:00:00Z");
  assert.equal(loadStatus(null, now).level, "demo");
  assert.equal(loadStatus([], now).level, "never");
  const ok = { startedAt: "2026-11-19T04:30:00Z", finishedAt: "2026-11-19T04:42:00Z", status: "ok" };
  assert.deepEqual(loadStatus([ok], now), { level: "ok", at: "19/11 04:42", message: null });
  assert.equal(loadStatus([ok], new Date("2026-11-20T12:00:00Z")).level, "stale");
  const failed = { startedAt: "2026-11-19T10:00:00Z", status: "failed", message: "connection refused" };
  const afterFail = loadStatus([ok, failed], now);
  assert.equal(afterFail.level, "failed");
  assert.match(afterFail.message, /connection refused/);
  assert.equal(loadStatus([failed], now).level, "failed");
  assert.equal(stamp("nope"), "");
});

test("password link: recovery, invite, errors, and URL cleaning", () => {
  assert.deepEqual(inspectAuthUrl("https://app.example/#access_token=a&type=recovery"), { kind: "recovery", hasCode: false });
  assert.equal(inspectAuthUrl("https://app.example/?code=abc&type=invite").hasCode, true);
  assert.equal(inspectAuthUrl("https://app.example/#/set-password?type=recovery").kind, "recovery");
  assert.equal(inspectAuthUrl("https://app.example/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired").error, "expired");
  assert.equal(inspectAuthUrl("https://app.example/").kind, "none");
  assert.equal(inspectAuthUrl("not a url").kind, "none");
  assert.equal(classifyLinkError("access_denied", "invalid token"), "invalid");
  assert.equal(classifyLinkError(null, "boom"), "other");
  assert.equal(cleanAuthUrl("https://app.example/path?code=1&x=2#access_token=t"), "/path?x=2");
});

test("new password rules", () => {
  assert.equal(validateNewPassword("", ""), "empty");
  assert.equal(validateNewPassword("12345", "12345"), "short");
  assert.equal(validateNewPassword("abcdef", ""), "confirm");
  assert.equal(validateNewPassword("abcdef", "abcdeg"), "mismatch");
  assert.equal(validateNewPassword("abcdef", "abcdef"), null);
  assert.equal(looksLikeEmail("a@b.co"), true);
  assert.equal(looksLikeEmail("a@b"), false);
});

test("typed order numbers: split, dedupe, report what could not be read", () => {
  assert.deepEqual(parseOrderNumbers("36340, 36341 36340;36342"), { numbers: ["36340", "36341", "36342"], invalid: [], tooMany: false });
  const bad = parseOrderNumbers("12 abc 0 -4 7");
  assert.deepEqual(bad.numbers, ["12", "7"]);
  assert.deepEqual(bad.invalid, ["abc", "0", "-4"]);
  assert.equal(parseOrderNumbers(Array.from({ length: 51 }, (_, i) => i + 1).join(",")).tooMany, true);
  assert.deepEqual(parseOrderNumbers(""), { numbers: [], invalid: [], tooMany: false });
});

const NOW = new Date("2026-12-03T14:00:00Z");
const row = (extra = {}) => ({ ...newRedelivery("36340", "2026-12-02T18:00:00Z"), ...extra });

test("a re-delivery lasts 7 days and can be removed or closed", () => {
  const r = newRedelivery("1", "2026-12-02T18:00:00Z");
  assert.equal(r.expiresAt, "2026-12-09T18:00:00.000Z");
  assert.equal(isActiveRedelivery(r), true);
  assert.equal(isActiveRedelivery({ ...r, removedAt: "x" }), false);
  assert.equal(isActiveRedelivery({ ...r, closedAt: "x" }), false);
});

test("first sighting stores the load it came back from and keeps it listed", () => {
  const { keep, changes } = evaluateRedeliveries([row()], { 36340: { loadId: 500, loadDeparted: "2026-12-02" } }, "2026-12-03", NOW);
  assert.deepEqual([...keep], ["36340"]);
  assert.equal(changes[0].status, "active");
  assert.equal(changes[0].initialLoad, 500);
});

test("the load it came back from never ends it; a new load that already left does", () => {
  const seen = (loadId, loadDeparted) => ({ 36340: { loadId, loadDeparted } });
  assert.deepEqual([...evaluateRedeliveries([row({ initialLoad: 500 })], seen(500, "2026-12-02"), "2026-12-03", NOW).keep], ["36340"]);
  assert.deepEqual([...evaluateRedeliveries([row({ initialLoad: 500 })], seen(501, "2026-12-03"), "2026-12-03", NOW).keep], ["36340"], "a new load leaving today does not end it yet");
  const ended = evaluateRedeliveries([row({ initialLoad: 500 })], seen(501, "2026-12-02"), "2026-12-03", NOW);
  assert.equal(ended.keep.size, 0);
  assert.match(ended.changes[0].endReason, /load 501/);
  assert.equal(evaluateRedeliveries([row({ initialLoad: 0 })], seen(400, "2026-11-28"), "2026-12-03", NOW).keep.size, 1, "an old load before entry does not end it");
  assert.equal(evaluateRedeliveries([row({ initialLoad: 0 })], seen(501, "2026-12-02"), "2026-12-03", NOW).keep.size, 0);
});

test("expired and unknown orders", () => {
  const expired = row({ expiresAt: "2026-12-03T13:00:00.000Z" });
  const unknown = row({ id: "u", orderId: "99999" });
  const { keep, changes } = evaluateRedeliveries([expired, unknown], { 36340: { loadId: 1, loadDeparted: null } }, "2026-12-03", NOW);
  assert.equal(keep.size, 0);
  assert.equal(changes[0].endReason, "expired");
  assert.equal(changes[1].status, "not_found");
});
