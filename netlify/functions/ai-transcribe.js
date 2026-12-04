import { handleTranscribeRequest } from "../../shared/transcribe-service.js";

/**
 * POST /api/ai-transcribe  { audioDataUrl }  ->  { transcript } or { transcript: null, notice }.
 * With AI_PROVIDER unset or "mock" nothing leaves the server and the answer is "not_configured".
 * Set AI_PROVIDER=openai and OPENAI_API_KEY to transcribe with the speech model.
 */
function env(name) {
  const value = Netlify.env.get(name);
  return value == null ? "" : value;
}

export default async (req) => {
  const result = await handleTranscribeRequest(req, {
    AI_PROVIDER: env("AI_PROVIDER") || "mock",
    OPENAI_API_KEY: env("OPENAI_API_KEY"),
    OPENAI_TRANSCRIBE_MODEL: env("OPENAI_TRANSCRIBE_MODEL") || "whisper-1",
    TRANSCRIBE_LANGUAGE: env("TRANSCRIBE_LANGUAGE"),
    SUPABASE_JWT_SECRET: env("SUPABASE_JWT_SECRET"),
    ALLOW_DEMO_TOKENS: env("ALLOW_DEMO_TOKENS") || "true",
  });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
};

export const config = {
  path: "/api/ai-transcribe",
  method: "POST",
};
