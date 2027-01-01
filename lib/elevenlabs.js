/**
 * Server-side ElevenLabs Text-to-Speech integration for OpenUltron.
 * Keeps ELEVENLABS_API_KEY strictly on the server (never exposed to clients).
 */

export const DEFAULT_VOICE_ID = "pNInz6obpgDQGcFmaJgB"; // Adam - Dominant, Firm
export const DEFAULT_MODEL_ID = "eleven_flash_v2_5";

export const ULTRON_VOICES = [
  { id: "pNInz6obpgDQGcFmaJgB", label: "Adam · Deep & Dominant (Ultron)" },
  { id: "onwK4e9ZLuTAKqWW03F9", label: "Daniel · Steady British" },
  { id: "nPczCjzI2devNBz1zQrb", label: "Brian · Resonant AI" },
  { id: "JBFqnCBsd6RMkjVDRZzb", label: "George · Mature Storyteller" },
  { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah · Confident Executive" },
];

const SAFE_VOICE_ID_RE = /^[A-Za-z0-9]{10,40}$/;

export function sanitizeSpeechText(rawText) {
  const cleaned = String(rawText ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > 1200 ? `${cleaned.slice(0, 1197).trim()}...` : cleaned;
}

export function resolveVoiceId(requestedVoiceId, envVoiceId = process.env.ELEVENLABS_VOICE_ID) {
  const req = String(requestedVoiceId || "").trim();
  if (req && SAFE_VOICE_ID_RE.test(req)) {
    return req;
  }
  const envVal = String(envVoiceId || "").trim();
  if (envVal && SAFE_VOICE_ID_RE.test(envVal)) {
    return envVal;
  }
  return DEFAULT_VOICE_ID;
}

export function getElevenLabsConfigStatus(env = process.env) {
  const apiKey = String(env?.ELEVENLABS_API_KEY || "").trim();
  const defaultVoiceId = resolveVoiceId(null, env?.ELEVENLABS_VOICE_ID);
  const modelId = String(env?.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID).trim() || DEFAULT_MODEL_ID;
  return {
    configured: Boolean(apiKey),
    provider: apiKey ? "elevenlabs" : "browser",
    default_voice_id: defaultVoiceId,
    model_id: modelId,
    voices: ULTRON_VOICES,
  };
}

export async function synthesizeUltronSpeech({
  text,
  voiceId,
  modelId,
  apiKey = process.env.ELEVENLABS_API_KEY,
  fetchImpl = globalThis.fetch,
} = {}) {
  const key = String(apiKey || "").trim();
  if (!key) {
    const err = new Error("ElevenLabs API key is not configured on this server.");
    err.status = 503;
    err.code = "ELEVENLABS_NOT_CONFIGURED";
    throw err;
  }

  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) {
    const err = new Error("Non-empty speech text is required.");
    err.status = 400;
    err.code = "INVALID_TEXT";
    throw err;
  }

  if (typeof fetchImpl !== "function") {
    const err = new Error("Fetch API unavailable in this runtime.");
    err.status = 500;
    throw err;
  }

  const resolvedVoiceId = resolveVoiceId(voiceId);
  const resolvedModelId = String(modelId || process.env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID).trim() || DEFAULT_MODEL_ID;
  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(resolvedVoiceId)}?output_format=mp3_44100_128`;

  const upstream = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "xi-api-key": key,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: cleanText,
      model_id: resolvedModelId,
      voice_settings: {
        stability: 0.48,
        similarity_boost: 0.82,
        style: 0.22,
        use_speaker_boost: true,
      },
    }),
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
  });

  if (!upstream.ok) {
    const detail = (await upstream.text().catch(() => "")).slice(0, 180);
    const err = new Error(`ElevenLabs TTS failed (${upstream.status}): ${detail || "Upstream error"}`);
    err.status = upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status || 502;
    err.code = "ELEVENLABS_UPSTREAM_ERROR";
    throw err;
  }

  const arrayBuf = await upstream.arrayBuffer();
  return {
    audioBuffer: Buffer.from(arrayBuf),
    contentType: upstream.headers.get("content-type") || "audio/mpeg",
    voiceId: resolvedVoiceId,
    modelId: resolvedModelId,
  };
}
