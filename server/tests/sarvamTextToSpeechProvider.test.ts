import { describe, expect, it, vi } from "vitest";

import type { TranslationEvent } from "@vaanibridge/shared";

import { SarvamTextToSpeechProvider } from "../src/providers/sarvam/sarvamTextToSpeechProvider";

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

describe("SarvamTextToSpeechProvider", () => {
  it("returns backend audio when sarvam succeeds", async () => {
    const provider = new SarvamTextToSpeechProvider({
      SARVAM_BASE_URL: "https://api.sarvam.ai",
      SARVAM_TTS_MODEL: "bulbul:v3",
      SARVAM_TTS_LANGUAGE: "hi-IN",
      SARVAM_TTS_SPEAKER: "shubh",
      SARVAM_TTS_OUTPUT_CODEC: "mp3",
      SARVAM_REQUEST_TIMEOUT_MS: 1000,
      SARVAM_API_KEY: "secret"
    } as never, {
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ audios: [Buffer.from([1, 2, 3]).toString("base64")] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      }))
    });

    const result = await provider.synthesize(makeTranslation());

    expect(result.playbackMode).toBe("audio");
    expect(result.audioBase64).toBe(Buffer.from([1, 2, 3]).toString("base64"));
  });

  it("falls back to browser tts for retryable failures and invalid audio", async () => {
    const provider = new SarvamTextToSpeechProvider({
      SARVAM_BASE_URL: "https://api.sarvam.ai",
      SARVAM_TTS_MODEL: "bulbul:v3",
      SARVAM_TTS_LANGUAGE: "hi-IN",
      SARVAM_TTS_SPEAKER: "shubh",
      SARVAM_TTS_OUTPUT_CODEC: "mp3",
      SARVAM_REQUEST_TIMEOUT_MS: 1000,
      SARVAM_API_KEY: "secret"
    } as never, {
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ audios: [""] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      }))
    });

    const result = await provider.synthesize(makeTranslation());

    expect(result.playbackMode).toBe("browser");
    expect(result.fallbackMessage).toContain("browser Hindi voice");
  });
});
