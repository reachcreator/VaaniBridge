import { describe, expect, it, vi } from "vitest";

import type { AudioChunkEvent, RealtimeEvent, TranscriptEvent, TranslationEvent } from "@vaanibridge/shared";

import { SessionCoordinator } from "../src/services/sessionCoordinator";

function makeAudioChunk(sequenceNumber: number): AudioChunkEvent {
  return {
    session_id: "session-1",
    segment_id: `audio-${sequenceNumber}`,
    sequence_number: sequenceNumber,
    event_type: "audio.chunk",
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    audio_base64: "AAA=",
    chunk_duration_ms: 250,
    sample_rate_hz: 48000
  };
}

function makeTranscript(
  sequenceNumber: number,
  text: string,
  eventType: TranscriptEvent["event_type"] = "transcript.final",
  speakerLabel?: string
): TranscriptEvent {
  return {
    session_id: "session-1",
    segment_id: `segment-${sequenceNumber}`,
    sequence_number: sequenceNumber,
    event_type: eventType,
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    text,
    confidence: 0.95,
    ...(speakerLabel ? { speaker_label: speakerLabel } : {}),
    start_ms: sequenceNumber * 1000,
    end_ms: sequenceNumber * 1000 + 400
  };
}

function makeTranslation(input: TranscriptEvent): TranslationEvent {
  return {
    session_id: input.session_id,
    segment_id: input.segment_id,
    sequence_number: input.sequence_number,
    event_type: "translation.final",
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    original_text: input.text,
    translated_text: `हिंदी: ${input.text}`,
    confidence: input.confidence,
    glossary_terms: [],
    ...(input.speaker_label ? { speaker_label: input.speaker_label } : {})
  };
}

describe("SessionCoordinator", () => {
  it("does not translate interim transcripts", async () => {
    vi.useFakeTimers();
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const translateFinalSegment = vi.fn(async (input: TranscriptEvent) => makeTranslation(input));

    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      translationBatchIntervalMs: 12000,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk() {
              handlers.onInterim(makeTranscript(1, "Interim only", "transcript.interim"));
            },
            async close() {
              return;
            }
          };
        }
      },
      translationProvider: {
        translateFinalSegment,
        dispose: vi.fn(async () => undefined)
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({ playbackMode: "browser" as const })),
        dispose: vi.fn(async () => undefined)
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest(makeAudioChunk(1));
    await vi.runAllTimersAsync();

    expect(translateFinalSegment).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("flushes immediately when the buffered transcript ends a sentence", async () => {
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const translateFinalSegment = vi.fn(async (input: TranscriptEvent) => makeTranslation(input));

    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      translationBatchIntervalMs: 12000,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk() {
              handlers.onFinal(makeTranscript(1, "Tomorrow we will review"));
              handlers.onFinal(makeTranscript(2, "the new product design."));
            },
            async close() {
              return;
            }
          };
        }
      },
      translationProvider: {
        translateFinalSegment,
        dispose: vi.fn(async () => undefined)
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({ playbackMode: "browser" as const })),
        dispose: vi.fn(async () => undefined)
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest(makeAudioChunk(1));

    expect(translateFinalSegment).toHaveBeenCalledTimes(1);
    expect(translateFinalSegment.mock.calls[0]?.[0].text).toBe("Tomorrow we will review the new product design.");
  });

  it("flushes buffered finals on the time window and cleans them up on stop", async () => {
    vi.useFakeTimers();
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const translateFinalSegment = vi.fn(async (input: TranscriptEvent) => makeTranslation(input));
    const disposeTranslation = vi.fn(async () => undefined);
    const disposeTts = vi.fn(async () => undefined);

    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      translationBatchIntervalMs: 12000,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk() {
              handlers.onFinal(makeTranscript(1, "Tomorrow we will review"));
            },
            async close() {
              return;
            }
          };
        }
      },
      translationProvider: {
        translateFinalSegment,
        dispose: disposeTranslation
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({ playbackMode: "browser" as const })),
        dispose: disposeTts
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest(makeAudioChunk(1));
    expect(translateFinalSegment).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(12000);
    expect(translateFinalSegment).toHaveBeenCalledTimes(1);

    await coordinator.stop("session-1");
    expect(disposeTranslation).toHaveBeenCalledTimes(1);
    expect(disposeTts).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it("deduplicates final transcript processing by segment id", async () => {
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      translationBatchIntervalMs: 1,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk(chunk: AudioChunkEvent) {
              handlers.onFinal({
                ...chunk,
                event_type: "transcript.final",
                text: "Hello.",
                confidence: 0.95,
                start_ms: 0,
                end_ms: 1000
              });
              handlers.onFinal({
                ...chunk,
                event_type: "transcript.final",
                text: "Hello.",
                confidence: 0.95,
                start_ms: 0,
                end_ms: 1000
              });
            },
            async close() {
              return;
            }
          };
        }
      },
      translationProvider: {
        translateFinalSegment: vi.fn(async (input) => makeTranslation(input)),
        dispose: vi.fn(async () => undefined)
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({ playbackMode: "audio" as const, audioBase64: "", mimeType: "audio/mpeg" as const })),
        dispose: vi.fn(async () => undefined)
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest(makeAudioChunk(1));

    expect(send.mock.calls.filter(([event]) => event.event_type === "translation.final")).toHaveLength(1);
    expect(send.mock.calls.filter(([event]) => event.event_type === "tts.ready")).toHaveLength(1);
  });

  it("rejects duplicate final transcripts that repeat the same text and timestamps", async () => {
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const translateFinalSegment = vi.fn(async (input: TranscriptEvent) => makeTranslation(input));

    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      translationBatchIntervalMs: 1,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk() {
              handlers.onFinal(makeTranscript(1, "Hello there."));
              handlers.onFinal({
                ...makeTranscript(2, " Hello   there. "),
                start_ms: 1000,
                end_ms: 1400
              });
            },
            async close() {
              return;
            }
          };
        }
      },
      translationProvider: {
        translateFinalSegment,
        dispose: vi.fn(async () => undefined)
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({ playbackMode: "browser" as const })),
        dispose: vi.fn(async () => undefined)
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest(makeAudioChunk(1));

    expect(translateFinalSegment).toHaveBeenCalledTimes(1);
  });

  it("flushes buffered text when the speaker changes and preserves the speaker label", async () => {
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const translateFinalSegment = vi.fn(async (input: TranscriptEvent) => makeTranslation(input));

    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      translationBatchIntervalMs: 12000,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk() {
              handlers.onFinal(makeTranscript(1, "Good morning", "transcript.final", "Speaker 1"));
              handlers.onFinal(makeTranscript(2, "Hello everyone.", "transcript.final", "Speaker 2"));
            },
            async close() {
              return;
            }
          };
        }
      },
      translationProvider: {
        translateFinalSegment,
        dispose: vi.fn(async () => undefined)
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({ playbackMode: "browser" as const })),
        dispose: vi.fn(async () => undefined)
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest(makeAudioChunk(1));

    await vi.waitFor(() => {
      expect(translateFinalSegment).toHaveBeenCalledTimes(2);
    });
    expect(translateFinalSegment.mock.calls[0]?.[0].speaker_label).toBe("Speaker 1");
    expect(translateFinalSegment.mock.calls[1]?.[0].speaker_label).toBe("Speaker 2");
  });
});
