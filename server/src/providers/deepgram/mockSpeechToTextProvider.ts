import type { AudioChunkEvent, TranscriptEvent } from "@vaanibridge/shared";

import type { SpeechToTextProvider, SpeechToTextStream, SpeechToTextStreamHandlers } from "../../types/providers";

function makeTranscript(chunk: AudioChunkEvent, text: string, eventType: TranscriptEvent["event_type"]): TranscriptEvent {
  return {
    ...chunk,
    event_type: eventType,
    text,
    confidence: eventType === "transcript.final" ? 0.91 : 0.72,
    start_ms: 0,
    end_ms: chunk.chunk_duration_ms
  };
}

export class MockSpeechToTextProvider implements SpeechToTextProvider {
  async createStream(handlers: SpeechToTextStreamHandlers): Promise<SpeechToTextStream> {
    const seenSegments = new Set<string>();

    return {
      async pushChunk(chunk: AudioChunkEvent) {
        const seed = `English chunk ${chunk.sequence_number}`;
        handlers.onInterim(makeTranscript(chunk, `${seed}...`, "transcript.interim"));

        if (!seenSegments.has(chunk.segment_id)) {
          seenSegments.add(chunk.segment_id);
          handlers.onFinal(makeTranscript(chunk, seed, "transcript.final"));
        }
      },
      async close() {
        return;
      }
    };
  }
}
