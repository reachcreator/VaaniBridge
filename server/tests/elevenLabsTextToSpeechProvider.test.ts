import { describe, expect, it, vi } from "vitest";

import type { TranslationEvent } from "@vaanibridge/shared";

import { ElevenLabsTextToSpeechProvider } from "../src/providers/tts/elevenLabsTextToSpeechProvider";

const baseEnv = {
  ELEVENLABS_API_KEY: "secret-key",
  ELEVENLABS_VOICE_ID: "voice-id",
  ELEVENLABS_MODEL_ID: "eleven_flash_v2_5",
  ELEVENLABS_OUTPUT_FORMAT: "mp3_44100_128",
  ELEVENLABS_LANGUAGE_CODE: "hi",
  PROVIDER_TIMEOUT_MS: 1000
} as never;

function makeTranslation(): TranslationEvent {
  return {
    session_id: "session-1",
    segment_id: "segment-1",
    sequence_number: 1,
    event_type: "translation.final",
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    original_text: "Tomorrow we will review the new product design.",
    translated_text: "कल हम नए उत्पाद के डिज़ाइन की समीक्षा करेंगे।",
    confidence: 0.95,
    glossary_terms: []
  };
}

describe("ElevenLabsTextToSpeechProvider", () => {
  it("returns backend audio when ElevenLabs succeeds", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer
    })));

    const provider = new ElevenLabsTextToSpeechProvider(baseEnv);
    const result = await provider.synthesize(makeTranslation());

    expect(result.playbackMode).toBe("audio");
    expect(result.audioBase64).toBe(Buffer.from([1, 2, 3]).toString("base64"));
  });

  it("falls back to browser TTS for retryable or credit-related failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: false,
      status: 429,
      text: async () => "credit limit reached"
    })));

    const provider = new ElevenLabsTextToSpeechProvider(baseEnv);
    const result = await provider.synthesize(makeTranslation());

    expect(result.playbackMode).toBe("browser");
    expect(result.fallbackMessage).toContain("browser Hindi voice");
  });
});
