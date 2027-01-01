/**
 * Unified 3-tier Voice / TTS Engine for OpenUltron & DeepSeek Harness Agent Chats
 *  1. Edge Neural TTS (@andresaya/edge-tts) — default free neural voices (no API key required)
 *  2. ElevenLabs API (optional REST integration when ELEVENLABS_API_KEY is set)
 *  3. Browser Web Speech API (client-side fallback when server synthesis is unavailable)
 */
import { EdgeTTS, Constants } from "@andresaya/edge-tts";
import {
  DEFAULT_VOICE_ID as DEFAULT_ELEVENLABS_VOICE,
  ULTRON_VOICES as ELEVENLABS_VOICES,
  getElevenLabsConfigStatus,
  sanitizeSpeechText,
  synthesizeUltronSpeech,
} from "./elevenlabs.js";

export const DEFAULT_TTS_PROVIDER = "edge";
export const DEFAULT_EDGE_VOICE = "en-US-ChristopherNeural";

export const EDGE_VOICES = [
  { id: "en-US-ChristopherNeural", label: "Christopher · Deep Commanding (Ultron)", lang: "en-US", gender: "Male" },
  { id: "en-US-GuyNeural", label: "Guy · Crisp Broadcast", lang: "en-US", gender: "Male" },
  { id: "en-GB-RyanNeural", label: "Ryan · Steady British AI", lang: "en-GB", gender: "Male" },
  { id: "en-US-AndrewMultilingualNeural", label: "Andrew · Confident Executive", lang: "en-US", gender: "Male" },
  { id: "en-US-AriaNeural", label: "Aria · Clear Assistant", lang: "en-US", gender: "Female" },
  { id: "en-GB-SoniaNeural", label: "Sonia · Warm British", lang: "en-GB", gender: "Female" },
];

const SAFE_EDGE_VOICE_RE = /^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9]{2,40}Neural$/;
const VALID_PROVIDERS = new Set(["edge", "elevenlabs", "browser"]);

let sharedEdgeInstance = null;

function getDefaultEdgeClient() {
  if (!sharedEdgeInstance) {
    sharedEdgeInstance = new EdgeTTS();
  }
  return sharedEdgeInstance;
}

export function resolveEdgeVoice(requestedVoiceId, envVoiceId = process.env.EDGE_TTS_VOICE) {
  const req = String(requestedVoiceId || "").trim();
  if (req && SAFE_EDGE_VOICE_RE.test(req)) return req;
  const envVal = String(envVoiceId || "").trim();
  if (envVal && SAFE_EDGE_VOICE_RE.test(envVal)) return envVal;
  return DEFAULT_EDGE_VOICE;
}

export function resolveTtsProvider(requestedProvider, env = process.env) {
  const req = String(requestedProvider || "").trim().toLowerCase();
  const elevenConfigured = Boolean(String(env?.ELEVENLABS_API_KEY || "").trim());

  if (VALID_PROVIDERS.has(req)) {
    if (req === "elevenlabs" && !elevenConfigured) {
      return DEFAULT_TTS_PROVIDER;
    }
    return req;
  }

  const envDefault = String(env?.TTS_PROVIDER || "").trim().toLowerCase();
  if (envDefault === "elevenlabs" && elevenConfigured) return "elevenlabs";
  if (envDefault === "browser") return "browser";
  return DEFAULT_TTS_PROVIDER;
}

export function getTtsConfigStatus(env = process.env) {
  const eleven = getElevenLabsConfigStatus(env);
  const defaultEdgeVoice = resolveEdgeVoice(null, env?.EDGE_TTS_VOICE);
  const defaultProvider = resolveTtsProvider(null, env);
  return {
    configured: true,
    default_provider: defaultProvider,
    provider: defaultProvider,
    edge_available: true,
    edge_package: "@andresaya/edge-tts",
    edge_repo: "https://github.com/andresayac/edge-tts",
    default_edge_voice: defaultEdgeVoice,
    edge_voices: EDGE_VOICES,
    elevenlabs_configured: eleven.configured,
    default_elevenlabs_voice: eleven.default_voice_id || DEFAULT_ELEVENLABS_VOICE,
    elevenlabs_voices: ELEVENLABS_VOICES,
    browser_fallback: true,
    // Backwards-compatible fields for older clients
    default_voice_id: defaultProvider === "elevenlabs" ? eleven.default_voice_id : defaultEdgeVoice,
    voices: defaultProvider === "elevenlabs" ? ELEVENLABS_VOICES : EDGE_VOICES,
  };
}

function sanitizeProsodyRate(rate) {
  const str = String(rate || "").trim();
  if (/^[+-]?\d{1,2}%$/.test(str)) return str;
  return "+4%";
}

function sanitizeProsodyPitch(pitch) {
  const str = String(pitch || "").trim();
  if (/^[+-]?\d{1,2}Hz$/i.test(str)) return str;
  return "-4Hz";
}

export async function synthesizeWithEdge({
  text,
  voiceId,
  rate = "+4%",
  pitch = "-4Hz",
  edgeClient = getDefaultEdgeClient(),
} = {}) {
  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) {
    const err = new Error("Non-empty speech text is required.");
    err.status = 400;
    err.code = "INVALID_TEXT";
    throw err;
  }

  const resolvedVoice = resolveEdgeVoice(voiceId);
  const result = await edgeClient.generate(cleanText, resolvedVoice, {
    outputFormat: Constants.OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    rate: sanitizeProsodyRate(rate),
    pitch: sanitizeProsodyPitch(pitch),
    timeout: 15000,
  });

  if (!result?.audio || result.audio.length === 0) {
    const err = new Error("Edge Neural TTS returned empty audio.");
    err.status = 502;
    err.code = "EDGE_EMPTY_AUDIO";
    throw err;
  }

  return {
    audioBuffer: Buffer.from(result.audio),
    contentType: result.format === "webm" ? "audio/webm" : "audio/mpeg",
    provider: "edge",
    voiceId: resolvedVoice,
    duration: result.duration ?? null,
    fallbackFrom: null,
  };
}

export async function synthesizeSpeech({
  text,
  provider,
  voiceId,
  rate,
  pitch,
  env = process.env,
  edgeClient,
  elevenlabsSynth = synthesizeUltronSpeech,
} = {}) {
  const cleanText = sanitizeSpeechText(text);
  if (!cleanText) {
    const err = new Error("Non-empty speech text is required.");
    err.status = 400;
    err.code = "INVALID_TEXT";
    throw err;
  }

  const chosenProvider = resolveTtsProvider(provider, env);
  if (chosenProvider === "browser") {
    const err = new Error("Browser Web Speech API requested.");
    err.status = 400;
    err.code = "USE_BROWSER_TTS";
    throw err;
  }

  if (chosenProvider === "elevenlabs") {
    try {
      const elevenRes = await elevenlabsSynth({
        text: cleanText,
        voiceId,
        apiKey: env?.ELEVENLABS_API_KEY,
      });
      return {
        ...elevenRes,
        provider: "elevenlabs",
        fallbackFrom: null,
      };
    } catch {
      // Automatically fall back to free Edge Neural TTS when ElevenLabs is unavailable
      const edgeFallback = await synthesizeWithEdge({
        text: cleanText,
        voiceId: resolveEdgeVoice(null, env?.EDGE_TTS_VOICE),
        rate,
        pitch,
        edgeClient,
      });
      return { ...edgeFallback, fallbackFrom: "elevenlabs" };
    }
  }

  return await synthesizeWithEdge({
    text: cleanText,
    voiceId,
    rate,
    pitch,
    edgeClient,
  });
}

export { sanitizeSpeechText };
