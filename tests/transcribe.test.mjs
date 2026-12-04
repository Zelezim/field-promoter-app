import assert from "node:assert/strict";
import test from "node:test";
import { handleTranscribeRequest, parseDataUrl } from "../shared/transcribe-service.js";
import { toneDataUrl } from "../shared/audio.js";
import { signHs256 } from "../shared/auth.js";

const env = { AI_PROVIDER: "mock", ALLOW_DEMO_TOKENS: "true", SUPABASE_JWT_SECRET: "", OPENAI_API_KEY: "" };
const request = (body, authorization = "Bearer demo.promo_camila", method = "POST") =>
  new Request("http://local/api/ai-transcribe", {
    method,
    headers: { authorization, "content-type": "application/json" },
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });

test("data URL parsing", () => {
  const parsed = parseDataUrl(toneDataUrl(0.05));
  assert.equal(parsed.mime, "audio/wav");
  assert.ok(parsed.bytes.length > 44);
  assert.equal(parseDataUrl("hello"), null);
});

test("requires POST and a valid token", async () => {
  assert.equal((await handleTranscribeRequest(request(null, "Bearer demo.x", "GET"), env)).status, 405);
  assert.equal((await handleTranscribeRequest(request({}, "Bearer nope"), env)).status, 401);
});

test("rejects bad payloads", async () => {
  assert.equal((await handleTranscribeRequest(request("{not json"), env)).status, 400);
  assert.equal((await handleTranscribeRequest(request({}), env)).status, 400);
  assert.equal((await handleTranscribeRequest(request({ audioDataUrl: "data:text/plain;base64,aGk=" }), env)).status, 400);
  assert.equal((await handleTranscribeRequest(request({ audioDataUrl: `data:audio/webm;base64,${"A".repeat(3_100_000)}` }), env)).status, 413);
});

test("mock provider answers 'not configured' and never calls out", async () => {
  let called = false;
  const result = await handleTranscribeRequest(request({ audioDataUrl: toneDataUrl(0.05) }), env, async () => { called = true; });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { transcript: null, notice: "not_configured" });
  assert.equal(called, false);
});

test("openai provider rejects demo tokens, needs a key, and returns the text", async () => {
  const secret = "unit-test-secret";
  const token = await signHs256({ sub: "00000000-0000-4000-8000-000000000001", exp: Math.floor(Date.now() / 1000) + 600 }, secret);
  const on = { ...env, AI_PROVIDER: "openai", SUPABASE_JWT_SECRET: secret };
  const body = { audioDataUrl: toneDataUrl(0.05) };
  assert.equal((await handleTranscribeRequest(request(body), on)).status, 401, "demo tokens stop working once a real provider is on");
  assert.equal((await handleTranscribeRequest(request(body, `Bearer ${token}`), on)).status, 503);
  const ok = await handleTranscribeRequest(request(body, `Bearer ${token}`), { ...on, OPENAI_API_KEY: "k" }, async (url) => {
    assert.match(String(url), /audio\/transcriptions/);
    return new Response(JSON.stringify({ text: " out since Monday " }), { status: 200 });
  });
  assert.deepEqual(ok.body, { transcript: "out since Monday" });
  const failed = await handleTranscribeRequest(request(body, `Bearer ${token}`), { ...on, OPENAI_API_KEY: "k" }, async () => new Response("boom", { status: 500 }));
  assert.equal(failed.status, 502);
});
