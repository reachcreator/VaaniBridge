import { DeepgramClient } from "@deepgram/sdk";
import type { AudioChunkEvent, TranscriptEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { SpeechToTextProvider, SpeechToTextStream, SpeechToTextStreamHandlers } from "../../types/providers";

const KEEPALIVE_INTERVAL_MS = 5000;

interface DeepgramResultsMessage {
  type: string;
  channel: {
    alternatives: Array<{
      transcript?: string;
      confidence: number;
      words?: Array<{
        speaker?: number;
      }>;
    }>;
  };
  metadata: {
    request_id: string;
  };
  start: number;
  duration: number;
  is_final: boolean;
}

interface LiveSocket {
  on(event: "message", callback: (message: DeepgramResultsMessage | { type: string }) => void): void;
  on(event: "error", callback: (error: Error) => void): void;
  connect(): LiveSocket;
  waitForOpen(): Promise<unknown>;
  sendMedia(message: ArrayBuffer | ArrayBufferView): void;
  sendFinalize(message: { type: "Finalize" }): void;
  sendCloseStream(message: { type: "CloseStream" }): void;
  sendKeepAlive(message: { type: "KeepAlive" }): void;
  close(): void;
}

interface LiveListenClient {
  listen: {
    v1: {
      connect(args: Record<string, unknown>): Promise<LiveSocket>;
    };
  };
}

interface DeepgramSpeechToTextProviderOptions {
  client?: LiveListenClient;
}

function getSpeakerLabel(words: Array<{ speaker?: number }> | undefined): string | undefined {
  if (!words || words.length === 0) {
    return undefined;
  }

  const counts = new Map<number, number>();
  for (const word of words) {
    if (typeof word.speaker !== "number") {
      continue;
    }

    counts.set(word.speaker, (counts.get(word.speaker) ?? 0) + 1);
  }

  const dominantSpeaker = [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0];
  return typeof dominantSpeaker === "number" ? `Speaker ${dominantSpeaker + 1}` : undefined;
}

function toTranscriptEvent(
  chunk: AudioChunkEvent,
  text: string,
  eventType: TranscriptEvent["event_type"],
  confidence: number,
  startMs: number,
  endMs: number,
  segmentId: string,
  speakerLabel?: string
): TranscriptEvent {
  return {
    session_id: chunk.session_id,
    segment_id: segmentId,
    sequence_number: chunk.sequence_number,
    event_type: eventType,
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    text,
    confidence,
    ...(speakerLabel ? { speaker_label: speakerLabel } : {}),
    start_ms: startMs,
    end_ms: endMs
  };
}

export class DeepgramSpeechToTextProvider implements SpeechToTextProvider {
  private readonly client: LiveListenClient;

  constructor(
    private readonly env: AppEnv,
    options: DeepgramSpeechToTextProviderOptions = {}
  ) {
    this.client = options.client ?? new DeepgramClient({ apiKey: env.DEEPGRAM_API_KEY }) as LiveListenClient;
  }

  async createStream(handlers: SpeechToTextStreamHandlers): Promise<SpeechToTextStream> {
    if (!this.env.DEEPGRAM_API_KEY) {
      throw new Error("DEEPGRAM_API_KEY is required when STT_PROVIDER_MODE=deepgram");
    }

    const connection = await this.client.listen.v1.connect({
      Authorization: `Token ${this.env.DEEPGRAM_API_KEY}`,
      model: this.env.DEEPGRAM_MODEL,
      language: this.env.DEEPGRAM_LANGUAGE,
      encoding: "linear16",
      channels: 1,
      sample_rate: 48000,
      punctuate: true,
      interim_results: true,
      diarize_model: "latest",
      endpointing: this.env.DEEPGRAM_ENDPOINTING_MS,
      smart_format: true
    });

    let lastChunk: AudioChunkEvent | null = null;
    let keepAliveTimer: ReturnType<typeof setInterval> | undefined;

    connection.on("message", (message) => {
      if (message.type !== "Results" || !lastChunk) {
        return;
      }

      const resultsMessage = message as DeepgramResultsMessage;

      const alternative = resultsMessage.channel.alternatives[0];
      if (!alternative) {
        return;
      }

      const transcript = alternative?.transcript?.trim();
      if (!transcript) {
        return;
      }
      const speakerLabel = getSpeakerLabel(alternative.words);

      const startMs = Math.max(0, Math.round(resultsMessage.start * 1000));
      const endMs = Math.max(startMs, Math.round((resultsMessage.start + resultsMessage.duration) * 1000));
      const baseSegmentId = [
        lastChunk.session_id,
        resultsMessage.metadata.request_id,
        startMs,
        endMs
      ].join("-");

      if (resultsMessage.is_final) {
        handlers.onFinal(
          toTranscriptEvent(
            lastChunk,
            transcript,
            "transcript.final",
            alternative.confidence,
            startMs,
            endMs,
            `${baseSegmentId}-final`,
            speakerLabel
          )
        );
        return;
      }

      handlers.onInterim(
        toTranscriptEvent(
          lastChunk,
          transcript,
          "transcript.interim",
          alternative.confidence,
          startMs,
          endMs,
          `${baseSegmentId}-interim`,
          speakerLabel
        )
      );
    });

    connection.on("error", (error) => {
      handlers.onError(error);
    });

    connection.connect();
    await connection.waitForOpen();

    keepAliveTimer = setInterval(() => {
      try {
        connection.sendKeepAlive({ type: "KeepAlive" });
      } catch (error) {
        if (error instanceof Error) {
          handlers.onError(error);
        }
      }
    }, KEEPALIVE_INTERVAL_MS);

    return {
      async pushChunk(chunk: AudioChunkEvent) {
        lastChunk = chunk;
        const audioBuffer = Buffer.from(chunk.audio_base64, "base64");
        connection.sendMedia(audioBuffer);
      },
      async close() {
        if (keepAliveTimer) {
          clearInterval(keepAliveTimer);
          keepAliveTimer = undefined;
        }

        try {
          connection.sendFinalize({ type: "Finalize" });
        } catch {
          // The socket may already be closed during teardown.
        }

        try {
          connection.sendCloseStream({ type: "CloseStream" });
        } catch {
          // The socket may already be closed during teardown.
        }

        connection.close();
      }
    };
  }
}
