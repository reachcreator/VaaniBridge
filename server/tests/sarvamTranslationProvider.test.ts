import { describe, expect, it, vi } from "vitest";

import type { TranscriptEvent } from "@vaanibridge/shared";

import { SarvamTranslationProvider } from "../src/providers/sarvam/sarvamTranslationProvider";

function makeTranscript(sequenceNumber: number, text: string): TranscriptEvent {
  return {
    session_id: "session-1",
    segment_id: `segment-${sequenceNumber}`,
    sequence_number: sequenceNumber,
    event_type: "transcript.final",
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    text,
    confidence: 0.9,
    start_ms: sequenceNumber * 1000,
    end_ms: sequenceNumber * 1000 + 500
  };
}

describe("SarvamTranslationProvider", () => {
  it("preserves FIFO ordering", async () => {
    let resolveFirst: ((value: Response) => void) | undefined;
    const fetchImpl = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveFirst = resolve;
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ translated_text: "दूसरा" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      }));

    const provider = new SarvamTranslationProvider({
      SARVAM_BASE_URL: "https://api.sarvam.ai",
      SARVAM_TRANSLATION_MODEL: "sarvam-translate:v1",
      SARVAM_TRANSLATION_SOURCE_LANGUAGE: "en-IN",
      SARVAM_TRANSLATION_TARGET_LANGUAGE: "hi-IN",
      SARVAM_TRANSLATION_MODE: "formal",
      SARVAM_REQUEST_TIMEOUT_MS: 1000,
      SARVAM_MAX_RETRIES: 3,
      SARVAM_API_KEY: "secret"
    } as never, { fetchImpl, sleep: vi.fn(async () => undefined) });

    const firstPromise = provider.translateFinalSegment(makeTranscript(1, "First"));
    const secondPromise = provider.translateFinalSegment(makeTranscript(2, "Second"));
    await Promise.resolve();

    resolveFirst?.(new Response(JSON.stringify({ translated_text: "पहला" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    }));

    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(first.translated_text).toBe("पहला");
    expect(second.translated_text).toBe("दूसरा");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries 429 responses using Retry-After when present", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response("later", {
        status: 429,
        headers: { "retry-after": "2" }
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ translated_text: "अनुवाद" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      }));

    const sleeps: number[] = [];
    const onDelay = vi.fn();
    const provider = new SarvamTranslationProvider({
      SARVAM_BASE_URL: "https://api.sarvam.ai",
      SARVAM_TRANSLATION_MODEL: "sarvam-translate:v1",
      SARVAM_TRANSLATION_SOURCE_LANGUAGE: "en-IN",
      SARVAM_TRANSLATION_TARGET_LANGUAGE: "hi-IN",
      SARVAM_TRANSLATION_MODE: "formal",
      SARVAM_REQUEST_TIMEOUT_MS: 1000,
      SARVAM_MAX_RETRIES: 3,
      SARVAM_API_KEY: "secret"
    } as never, {
      fetchImpl,
      sleep: vi.fn(async (ms: number) => {
        sleeps.push(ms);
      }),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    const result = await provider.translateFinalSegment(makeTranscript(1, "Retry"), { onDelay });

    expect(onDelay).toHaveBeenCalled();
    expect(sleeps).toContain(2000);
    expect(result.translated_text).toBe("अनुवाद");
  });
});
