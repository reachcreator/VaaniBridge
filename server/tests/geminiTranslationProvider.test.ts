import { describe, expect, it, vi } from "vitest";

import type { TranscriptEvent } from "@vaanibridge/shared";

import { GeminiTranslationProvider, TEMPORARY_DELAY_MESSAGE } from "../src/providers/translation/geminiTranslationProvider";

const baseEnv = {
  GEMINI_API_KEY: "test-key",
  GEMINI_MODEL: "gemini-2.5-flash",
  GEMINI_MAX_REQUESTS_PER_MINUTE: 4,
  TRANSLATION_MAX_RETRIES: 3,
  PROVIDER_TIMEOUT_MS: 1000
} as never;

function makeTranscript(sequence: number, text: string): TranscriptEvent {
  return {
    session_id: "session-1",
    segment_id: `segment-${sequence}`,
    sequence_number: sequence,
    event_type: "transcript.final",
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    text,
    confidence: 0.9,
    start_ms: sequence * 1000,
    end_ms: sequence * 1000 + 500
  };
}

describe("GeminiTranslationProvider", () => {
  it("preserves FIFO ordering without concurrent Gemini requests", async () => {
    let resolveFirst: ((value: { text: string }) => void) | undefined;
    const generateContent = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveFirst = resolve;
      }))
      .mockResolvedValueOnce({ text: "दूसरा" });

    const provider = new GeminiTranslationProvider(baseEnv, {
      client: { models: { generateContent } },
      sleep: vi.fn(async () => undefined),
      now: (() => {
        let tick = 0;
        return () => tick++ * 20000;
      })(),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    const firstPromise = provider.translateFinalSegment(makeTranscript(1, "First"));
    const secondPromise = provider.translateFinalSegment(makeTranscript(2, "Second"));
    await Promise.resolve();

    expect(generateContent).toHaveBeenCalledTimes(1);

    resolveFirst?.({ text: "पहला" });

    const [first, second] = await Promise.all([firstPromise, secondPromise]);

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(first.translated_text).toBe("पहला");
    expect(second.translated_text).toBe("दूसरा");
    expect(first.segment_id).toBe("segment-1");
    expect(second.segment_id).toBe("segment-2");
  });

  it("waits for the configured per-minute rate limit", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const provider = new GeminiTranslationProvider(baseEnv, {
      client: {
        models: {
          generateContent: vi.fn(async () => ({ text: "अनुवाद" }))
        }
      },
      sleep: vi.fn(async (ms: number) => {
        sleeps.push(ms);
        now += ms;
      }),
      now: () => now,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    await provider.translateFinalSegment(makeTranscript(1, "One"));
    await provider.translateFinalSegment(makeTranscript(2, "Two"));

    expect(sleeps).toContain(15000);
  });

  it("parses retry delay metadata for 429 responses", async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("429 RESOURCE_EXHAUSTED"), {
        statusDetails: [{ metadata: { retryDelay: "retry in 12s" } }]
      }))
      .mockResolvedValueOnce({ text: "ठीक है" });

    const onDelay = vi.fn();
    const sleeps: number[] = [];
    const provider = new GeminiTranslationProvider(baseEnv, {
      client: { models: { generateContent } },
      sleep: vi.fn(async (ms: number) => {
        sleeps.push(ms);
      }),
      now: () => 0,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    const result = await provider.translateFinalSegment(makeTranscript(1, "Okay"), { onDelay });

    expect(onDelay).toHaveBeenCalledWith(TEMPORARY_DELAY_MESSAGE);
    expect(sleeps).toContain(12000);
    expect(result.translated_text).toBe("ठीक है");
  });

  it("falls back to exponential backoff when the server omits retry metadata", async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(new Error("429 RESOURCE_EXHAUSTED"))
      .mockResolvedValueOnce({ text: "फिर से" });

    const sleeps: number[] = [];
    const provider = new GeminiTranslationProvider(baseEnv, {
      client: { models: { generateContent } },
      sleep: vi.fn(async (ms: number) => {
        sleeps.push(ms);
      }),
      now: () => 0,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    await provider.translateFinalSegment(makeTranscript(1, "Retry"));

    expect(sleeps).toContain(10000);
  });

  it("retries the exact queued item without dropping the next item", async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(new Error("429 RESOURCE_EXHAUSTED retryDelay 10s"))
      .mockResolvedValueOnce({ text: "पहला उत्तर" })
      .mockResolvedValueOnce({ text: "दूसरा उत्तर" });

    const provider = new GeminiTranslationProvider(baseEnv, {
      client: { models: { generateContent } },
      sleep: vi.fn(async () => undefined),
      now: (() => {
        let tick = 0;
        return () => tick++ * 15000;
      })(),
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    const [first, second] = await Promise.all([
      provider.translateFinalSegment(makeTranscript(1, "First")),
      provider.translateFinalSegment(makeTranscript(2, "Second"))
    ]);

    expect(first.translated_text).toBe("पहला उत्तर");
    expect(second.translated_text).toBe("दूसरा उत्तर");
    expect(generateContent).toHaveBeenCalledTimes(3);
  });

  it("fails with a friendly message after retry exhaustion", async () => {
    const generateContent = vi.fn(async () => {
      throw new Error("429 RESOURCE_EXHAUSTED Retry-After 2");
    });

    const provider = new GeminiTranslationProvider(baseEnv, {
      client: { models: { generateContent } },
      sleep: vi.fn(async () => undefined),
      now: () => 0,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    });

    await expect(provider.translateFinalSegment(makeTranscript(1, "Fail"))).rejects.toThrow(
      TEMPORARY_DELAY_MESSAGE
    );
    expect(generateContent).toHaveBeenCalledTimes(4);
  });
});
