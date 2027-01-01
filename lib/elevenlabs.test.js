import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MODEL_ID,
  DEFAULT_VOICE_ID,
  ULTRON_VOICES,
  getElevenLabsConfigStatus,
  resolveVoiceId,
  sanitizeSpeechText,
  synthesizeUltronSpeech,
} from "./elevenlabs.js";

test("sanitizeSpeechText normalizes whitespace and enforces 1200-char ceiling", () => {
  assert.equal(sanitizeSpeechText("   "), "");
  assert.equal(sanitizeSpeechText("Hello\n\t  Ultron   core"), "Hello Ultron core");
  const long = "a".repeat(1400);
  const clipped = sanitizeSpeechText(long);
  assert.equal(clipped.length, 1200);
  assert.ok(clipped.endsWith("..."));
});

test("resolveVoiceId accepts valid voice IDs and rejects unsafe path characters", () => {
  assert.equal(resolveVoiceId("onwK4e9ZLuTAKqWW03F9"), "onwK4e9ZLuTAKqWW03F9");
  assert.equal(resolveVoiceId("../etc/passwd"), DEFAULT_VOICE_ID);
  assert.equal(resolveVoiceId("bad?query=1", "nPczCjzI2devNBz1zQrb"), "nPczCjzI2devNBz1zQrb");
  assert.equal(resolveVoiceId("", ""), DEFAULT_VOICE_ID);
});

test("getElevenLabsConfigStatus reports status safely without exposing API keys", () => {
  const unconfigured = getElevenLabsConfigStatus({});
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.provider, "browser");
  assert.equal(unconfigured.voices.length, ULTRON_VOICES.length);

  const secret = "sk_test_secret_value_999";
  const configured = getElevenLabsConfigStatus({ ELEVENLABS_API_KEY: secret });
  assert.equal(configured.configured, true);
  assert.equal(configured.provider, "elevenlabs");
  assert.equal(configured.model_id, DEFAULT_MODEL_ID);
  assert.equal(JSON.stringify(configured).includes(secret), false);
});

test("synthesizeUltronSpeech throws 503 when key is missing and 400 when text is empty", async () => {
  await assert.rejects(
    () => synthesizeUltronSpeech({ text: "Hi", apiKey: "" }),
    (err) => err.status === 503 && err.code === "ELEVENLABS_NOT_CONFIGURED"
  );
  await assert.rejects(
    () => synthesizeUltronSpeech({ text: "   ", apiKey: "sk_dummy" }),
    (err) => err.status === 400 && err.code === "INVALID_TEXT"
  );
});

test("synthesizeUltronSpeech calls ElevenLabs endpoint with xi-api-key and returns MP3 buffer", async () => {
  let capturedUrl = "";
  let capturedOpts = null;
  const mockAudio = Uint8Array.from([0x49, 0x44, 0x33, 0x04]);

  const fakeFetch = async (url, opts) => {
    capturedUrl = url;
    capturedOpts = opts;
    return {
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === "content-type" ? "audio/mpeg" : null) },
      arrayBuffer: async () => mockAudio.buffer,
    };
  };

  const result = await synthesizeUltronSpeech({
    text: "All departments ready.",
    voiceId: "onwK4e9ZLuTAKqWW03F9",
    apiKey: "sk_dummy_123",
    fetchImpl: fakeFetch,
  });

  assert.match(capturedUrl, /https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\/onwK4e9ZLuTAKqWW03F9/);
  assert.equal(capturedOpts.headers["xi-api-key"], "sk_dummy_123");
  const parsedBody = JSON.parse(capturedOpts.body);
  assert.equal(parsedBody.text, "All departments ready.");
  assert.equal(parsedBody.model_id, DEFAULT_MODEL_ID);
  assert.equal(Buffer.isBuffer(result.audioBuffer), true);
  assert.equal(result.audioBuffer.length, 4);
  assert.equal(result.contentType, "audio/mpeg");
});
