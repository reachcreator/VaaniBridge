import type { AudioChunkEvent, TranscriptEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { SpeechToTextProvider, SpeechToTextStream, SpeechToTextStreamHandlers } from "../../types/providers";

function makeTranscript(chunk: AudioChunkEvent, transcript: string, eventType: TranscriptEvent["event_type"]): TranscriptEvent {
  return {
    ...chunk,
    event_type: eventType,
    text: transcript,
    confidence: eventType === "transcript.final" ? 0.9 : 0.7,
    start_ms: 0,
    end_ms: chunk.chunk_duration_ms
  };
}

export class DeepgramSpeechToTextProvider implements SpeechToTextProvider {
  constructor(private readonly env: AppEnv) {}

  async createStream(handlers: SpeechToTextStreamHandlers): Promise<SpeechToTextStream> {
    if (!this.env.DEEPGRAM_API_KEY) {
      throw new Error("DEEPGRAM_API_KEY is required when STT_PROVIDER_MODE=deepgram");
    }

    return {
      async pushChunk(chunk: AudioChunkEvent) {
        handlers.onInterim(makeTranscript(chunk, `Deepgram interim ${chunk.sequence_number}`, "transcript.interim"));
        handlers.onFinal(makeTranscript(chunk, `Deepgram final ${chunk.sequence_number}`, "transcript.final"));
      },
      async close() {
        return;
      }
    };
  }
}
