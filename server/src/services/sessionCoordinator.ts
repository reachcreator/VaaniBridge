import {
  createBaseEvent,
  type AudioChunkEvent,
  type RealtimeEvent,
  type SessionStateEvent,
  type TranscriptEvent
} from "@vaanibridge/shared";

import type { FastifyBaseLogger } from "fastify";

import type { TextToSpeechProvider, TranslationProvider, SpeechToTextProvider } from "../types/providers";

export interface SessionCoordinatorDependencies {
  sttProvider: SpeechToTextProvider;
  translationProvider: TranslationProvider;
  ttsProvider: TextToSpeechProvider;
  send(event: RealtimeEvent): void;
  logger: FastifyBaseLogger;
}

export class SessionCoordinator {
  private readonly seenSegmentIds = new Set<string>();
  private currentSequence = 0;
  private started = false;

  constructor(private readonly deps: SessionCoordinatorDependencies) {}

  async start(sessionId: string): Promise<void> {
    if (this.started) {
      return;
    }

    this.started = true;
    this.deps.send(
      {
        ...createBaseEvent({
          session_id: sessionId,
          segment_id: "session-start",
          sequence_number: 0,
          event_type: "session.started",
          source_language: "en",
          target_language: "hi"
        }),
        message: "Session started"
      } satisfies SessionStateEvent
    );
  }

  async attachStream(): Promise<void> {
    const stream = await this.deps.sttProvider.createStream({
      onInterim: (event) => this.deps.send(event),
      onFinal: async (event) => {
        this.deps.send(event);
        await this.handleFinalTranscript(event);
      },
      onError: (error) => {
        this.deps.logger.error({ err: error }, "speech-to-text stream failed");
      }
    });

    this.stream = stream;
  }

  private stream: Awaited<ReturnType<SpeechToTextProvider["createStream"]>> | undefined;

  async ingest(chunk: AudioChunkEvent): Promise<void> {
    this.currentSequence = Math.max(this.currentSequence, chunk.sequence_number);
    await this.stream?.pushChunk(chunk);
  }

  async pause(sessionId: string): Promise<void> {
    this.deps.send(
      {
        ...createBaseEvent({
          session_id: sessionId,
          segment_id: "session-paused",
          sequence_number: this.currentSequence,
          event_type: "session.paused",
          source_language: "en",
          target_language: "hi"
        }),
        message: "Session paused"
      } satisfies SessionStateEvent
    );
  }

  async stop(sessionId: string): Promise<void> {
    await this.stream?.close();
    this.deps.send(
      {
        ...createBaseEvent({
          session_id: sessionId,
          segment_id: "session-ended",
          sequence_number: this.currentSequence,
          event_type: "session.ended",
          source_language: "en",
          target_language: "hi"
        }),
        message: "Session ended"
      } satisfies SessionStateEvent
    );
  }

  private async handleFinalTranscript(event: TranscriptEvent): Promise<void> {
    if (this.seenSegmentIds.has(event.segment_id)) {
      return;
    }

    this.seenSegmentIds.add(event.segment_id);

    const translation = await this.deps.translationProvider.translateFinalSegment(event);
    this.deps.send(translation);

    const tts = await this.deps.ttsProvider.synthesize(translation);
    this.deps.send({
      ...createBaseEvent({
        session_id: translation.session_id,
        segment_id: translation.segment_id,
        sequence_number: translation.sequence_number,
        event_type: "tts.ready",
        source_language: "en",
        target_language: "hi"
      }),
      translated_text: translation.translated_text,
      audio_base64: tts.audioBase64,
      mime_type: tts.mimeType
    });
  }
}
