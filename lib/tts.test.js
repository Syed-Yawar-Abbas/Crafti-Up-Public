import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_EDGE_VOICE,
  getTtsConfigStatus,
  resolveEdgeVoice,
  resolveTtsProvider,
  synthesizeSpeech,
} from "./tts.js";

test("resolveEdgeVoice accepts Neural voice IDs and rejects unsafe strings", () => {
  assert.equal(resolveEdgeVoice("en-GB-RyanNeural"), "en-GB-RyanNeural");
  assert.equal(resolveEdgeVoice("en-US-AriaNeural"), "en-US-AriaNeural");
  assert.equal(resolveEdgeVoice("../evil/voice"), DEFAULT_EDGE_VOICE);
  assert.equal(resolveEdgeVoice("not-a-valid-voice"), DEFAULT_EDGE_VOICE);
});

test("getTtsConfigStatus defaults to free Edge Neural TTS and never exposes API keys", () => {
  const noKeys = getTtsConfigStatus({});
  assert.equal(noKeys.default_provider, "edge");
  assert.equal(noKeys.edge_available, true);
  assert.equal(noKeys.elevenlabs_configured, false);
  assert.equal(noKeys.browser_fallback, true);
  assert.ok(noKeys.edge_voices.length >= 4);

  const withEleven = getTtsConfigStatus({ ELEVENLABS_API_KEY: "sk-super-secret-value" });
  assert.equal(withEleven.default_provider, "edge");
  assert.equal(withEleven.elevenlabs_configured, true);
  assert.equal(JSON.stringify(withEleven).includes("sk-super-secret-value"), false);
});

test("resolveTtsProvider falls back from elevenlabs to edge when key is missing", () => {
  assert.equal(resolveTtsProvider("elevenlabs", {}), "edge");
  assert.equal(resolveTtsProvider("elevenlabs", { ELEVENLABS_API_KEY: "sk-test" }), "elevenlabs");
  assert.equal(resolveTtsProvider("browser", {}), "browser");
  assert.equal(resolveTtsProvider("unknown", {}), "edge");
});

test("synthesizeSpeech validates empty text and runs Edge Neural TTS by default", async () => {
  await assert.rejects(
    () => synthesizeSpeech({ text: "   ", env: {} }),
    (err) => err.status === 400
  );

  let calledVoice = null;
  const mockEdge = {
    generate: async (txt, voice) => {
      calledVoice = voice;
      return {
        audio: Buffer.from(`MP3:${txt}`),
        format: "mp3",
        duration: 1.5,
      };
    },
  };

  const res = await synthesizeSpeech({
    text: "Hello from Ultron",
    voiceId: "en-GB-RyanNeural",
    env: {},
    edgeClient: mockEdge,
  });
  assert.equal(res.provider, "edge");
  assert.equal(res.voiceId, "en-GB-RyanNeural");
  assert.equal(calledVoice, "en-GB-RyanNeural");
  assert.equal(res.contentType, "audio/mpeg");
  assert.equal(res.fallbackFrom, null);
});

test("synthesizeSpeech falls back from ElevenLabs to Edge Neural TTS on upstream failure", async () => {
  const mockEdge = {
    generate: async () => ({
      audio: Buffer.from("EDGE_AUDIO"),
      format: "mp3",
      duration: 2.0,
    }),
  };
  const failingEleven = async () => {
    const err = new Error("Upstream quota");
    err.status = 429;
    throw err;
  };

  const res = await synthesizeSpeech({
    text: "Testing fallback",
    provider: "elevenlabs",
    env: { ELEVENLABS_API_KEY: "sk-test" },
    edgeClient: mockEdge,
    elevenlabsSynth: failingEleven,
  });
  assert.equal(res.provider, "edge");
  assert.equal(res.fallbackFrom, "elevenlabs");
  assert.equal(res.audioBuffer.toString(), "EDGE_AUDIO");
});
