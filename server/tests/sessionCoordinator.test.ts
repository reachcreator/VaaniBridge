import { describe, expect, it, vi } from "vitest";

import type { AudioChunkEvent, RealtimeEvent } from "@vaanibridge/shared";

import { SessionCoordinator } from "../src/services/sessionCoordinator";

describe("SessionCoordinator", () => {
  it("deduplicates final transcript processing by segment id", async () => {
    const send = vi.fn<(event: RealtimeEvent) => void>();
    const coordinator = new SessionCoordinator({
      logger: { error: vi.fn() } as never,
      send,
      sttProvider: {
        async createStream(handlers) {
          return {
            async pushChunk(chunk: AudioChunkEvent) {
              handlers.onFinal({
                ...chunk,
                event_type: "transcript.final",
                text: "Hello",
                confidence: 0.95,
                start_ms: 0,
                end_ms: 1000
              });
              handlers.onFinal({
                ...chunk,
                event_type: "transcript.final",
                text: "Hello",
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
        translateFinalSegment: vi.fn(async (input) => ({
          session_id: input.session_id,
          segment_id: input.segment_id,
          sequence_number: input.sequence_number,
          event_type: "translation.final" as const,
          source_language: "en" as const,
          target_language: "hi" as const,
          created_at: new Date().toISOString(),
          original_text: input.text,
          translated_text: "नमस्ते",
          confidence: 0.95,
          glossary_terms: []
        }))
      },
      ttsProvider: {
        synthesize: vi.fn(async () => ({
          audioBase64: "",
          mimeType: "audio/mpeg" as const
        }))
      }
    });

    await coordinator.attachStream();
    await coordinator.ingest({
      session_id: "session-1",
      segment_id: "segment-1",
      sequence_number: 1,
      event_type: "audio.chunk",
      source_language: "en",
      target_language: "hi",
      created_at: new Date().toISOString(),
      audio_base64: "AAA=",
      chunk_duration_ms: 250
    });

    expect(send.mock.calls.filter(([event]) => event.event_type === "translation.final")).toHaveLength(1);
    expect(send.mock.calls.filter(([event]) => event.event_type === "tts.ready")).toHaveLength(1);
  });
});
