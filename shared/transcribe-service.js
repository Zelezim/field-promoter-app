import { baseMime } from "./audio.js";
import { authenticate } from "./auth.js";

/**
 * Transcribe a stock-out voice note. Same shape as the audit function: the browser sends the JWT, the
 * model key stays on the server, and with no provider configured the answer is a clear "not configured".
 * The audio travels as a data URL in the JSON body (a few seconds of speech is well under the limit).
 */

const MAX_DATA_URL = 3_000_000;

function reply(body, status) {
  return { status, body };
}

async function openAiTranscribe(bytes, mime, env, fetchImpl) {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime }), `note.${mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm"}`);
  form.append("model", env.OPENAI_TRANSCRIBE_MODEL || "whisper-1");
  if (env.TRANSCRIBE_LANGUAGE) form.append("language", env.TRANSCRIBE_LANGUAGE);
  const response = await fetchImpl("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: form,
  });
  if (!response.ok) {
    const error = new Error(`openai_${response.status}`);
    error.detail = (await response.text()).slice(0, 200);
    throw error;
  }
  const payload = await response.json();
  return String(payload.text || "").trim();
}

export function parseDataUrl(dataUrl) {
  const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s.exec(String(dataUrl || ""));
  if (!match) return null;
  return { mime: baseMime(match[1]), bytes: Uint8Array.from(Buffer.from(match[2], "base64")) };
}

export async function handleTranscribeRequest(request, env, fetchImpl = fetch) {
  if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const auth = await authenticate(request.headers.get("authorization"), env);
  if (auth.error) return reply({ error: auth.error }, auth.status);

  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "invalid_json" }, 400);
  }
  const audio = typeof body?.audioDataUrl === "string" ? body.audioDataUrl : "";
  if (!audio) return reply({ error: "invalid_payload" }, 400);
  if (audio.length > MAX_DATA_URL) return reply({ error: "audio_too_large" }, 413);
  const parsed = parseDataUrl(audio);
  if (!parsed || !parsed.mime.startsWith("audio/")) return reply({ error: "invalid_audio" }, 400);

  const provider = env.AI_PROVIDER || "mock";
  if (provider !== "openai") return reply({ transcript: null, notice: "not_configured" }, 200);
  if (!env.OPENAI_API_KEY) return reply({ error: "openai_key_missing" }, 503);
  try {
    return reply({ transcript: await openAiTranscribe(parsed.bytes, parsed.mime, env, fetchImpl) }, 200);
  } catch (error) {
    return reply({ error: "openai_failed", detail: error.message }, 502);
  }
}
