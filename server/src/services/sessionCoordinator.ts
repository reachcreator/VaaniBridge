import {
  createBaseEvent,
  type AudioChunkEvent,
  type RealtimeEvent,
  type SessionStateEvent,
  type TranscriptEvent
} from "@vaanibridge/shared";

import type { FastifyBaseLogger } from "fastify";

import { TEMPORARY_DELAY_MESSAGE } from "../providers/translation/geminiTranslationProvider";
import type { TextToSpeechProvider, TranslationProvider, SpeechToTextProvider } from "../types/providers";

const SENTENCE_END_PATTERN = /[.!?]\s*$|[।]\s*$/u;
const MAX_BUFFER_CHARACTERS = 240;

export interface SessionCoordinatorDependencies {
  sttProvider: SpeechToTextProvider;
  translationProvider: TranslationProvider;
  ttsProvider: TextToSpeechProvider;
  send(event: RealtimeEvent): void;
  logger: FastifyBaseLogger;
  translationBatchIntervalMs: number;
}

interface BufferedTranscript {
  texts: string[];
  speakerLabel?: string;
  firstSequenceNumber: number;
  lastSequenceNumber: number;
  firstStartMs: number;
  lastEndMs: number;
  confidenceTotal: number;
  segmentIds: string[];
  sessionId: string;
}

export class SessionCoordinator {
  private readonly seenSegmentIds = new Set<string>();
  private readonly seenTranscriptFingerprints = new Set<string>();
  private readonly seenPlaybackIds = new Set<string>();
  private currentSequence = 0;
  private started = false;
  private stopped = false;
  private stopping = false;
  private stream: Awaited<ReturnType<SpeechToTextProvider["createStream"]>> | undefined;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private pendingBuffer: BufferedTranscript | null = null;
  private pendingTranslations = new Set<Promise<void>>();

  constructor(private readonly deps: SessionCoordinatorDependencies) {}

  async start(sessionId: string): Promise<void> {
    if (this.started || this.stopped) {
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
      onFinal: (event) => {
        this.deps.send(event);
        this.bufferFinalTranscript(event);
      },
      onError: (error) => {
        this.deps.logger.error({ err: error }, "speech-to-text stream failed");
        if (this.stopped || !this.started) {
          return;
        }

        this.deps.send({
          ...createBaseEvent({
            session_id: this.pendingBuffer?.sessionId ?? "stt-session",
            segment_id: "stt-error",
            sequence_number: this.currentSequence,
            event_type: "session.error",
            source_language: "en",
            target_language: "hi"
          }),
          message: error.message || "Speech recognition could not continue.",
          code: "STT_STREAM_FAILED"
        });
      }
    });

    this.stream = stream;
  }

  async ingest(chunk: AudioChunkEvent): Promise<void> {
    if (this.stopped) {
      return;
    }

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
    if (this.stopped || this.stopping) {
      return;
    }

    this.stopping = true;
    this.clearFlushTimer();
    await this.flushPendingBuffer();
    await this.stream?.close();
    await Promise.allSettled([...this.pendingTranslations]);
    await Promise.allSettled([this.deps.translationProvider.dispose(), this.deps.ttsProvider.dispose()]);
    this.stopped = true;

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

  private bufferFinalTranscript(event: TranscriptEvent): void {
    const normalizedText = event.text.trim().replace(/\s+/gu, " ").toLowerCase();
    const transcriptFingerprint = `${normalizedText}|${event.start_ms}|${event.end_ms}`;
    if (
      this.stopped
      || this.seenSegmentIds.has(event.segment_id)
      || !normalizedText
      || this.seenTranscriptFingerprints.has(transcriptFingerprint)
    ) {
      return;
    }

    const text = event.text.trim();
    if (!text) {
      return;
    }

    this.seenSegmentIds.add(event.segment_id);
    this.seenTranscriptFingerprints.add(transcriptFingerprint);

    if (this.pendingBuffer && (this.pendingBuffer.speakerLabel ?? "") !== (event.speaker_label ?? "")) {
      void this.flushPendingBuffer().then(() => {
        this.seedPendingBuffer(event, text);
        this.flushIfBufferIsReady();
      });
      return;
    }

    if (!this.pendingBuffer) {
      this.seedPendingBuffer(event, text);
    } else {
      this.pendingBuffer.texts.push(text);
      this.pendingBuffer.lastSequenceNumber = event.sequence_number;
      this.pendingBuffer.lastEndMs = event.end_ms;
      this.pendingBuffer.confidenceTotal += event.confidence;
      this.pendingBuffer.segmentIds.push(event.segment_id);
    }

    this.flushIfBufferIsReady();
  }

  private seedPendingBuffer(event: TranscriptEvent, text: string): void {
    this.pendingBuffer = {
      texts: [text],
      ...(event.speaker_label ? { speakerLabel: event.speaker_label } : {}),
      firstSequenceNumber: event.sequence_number,
      lastSequenceNumber: event.sequence_number,
      firstStartMs: event.start_ms,
      lastEndMs: event.end_ms,
      confidenceTotal: event.confidence,
      segmentIds: [event.segment_id],
      sessionId: event.session_id
    };
  }

  private flushIfBufferIsReady(): void {
    if (!this.pendingBuffer) {
      return;
    }

    const combinedText = this.pendingBuffer.texts.join(" ").trim();
    if (SENTENCE_END_PATTERN.test(combinedText) || combinedText.length >= MAX_BUFFER_CHARACTERS) {
      void this.flushPendingBuffer();
      return;
    }

    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    this.clearFlushTimer();
    this.flushTimer = setTimeout(() => {
      void this.flushPendingBuffer();
    }, this.deps.translationBatchIntervalMs);
  }

  private clearFlushTimer(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
  }

  private async flushPendingBuffer(): Promise<void> {
    this.clearFlushTimer();
    const buffer = this.pendingBuffer;
    this.pendingBuffer = null;

    if (!buffer) {
      return;
    }

    const translationPromise = this.translateBufferedTranscript(buffer)
      .catch((error) => {
        const detail = error instanceof Error ? error.message : TEMPORARY_DELAY_MESSAGE;
        this.deps.logger.error({ err: error }, "translation or tts failed");
        if (this.stopped) {
          return;
        }
        this.deps.send({
          ...createBaseEvent({
            session_id: buffer.sessionId,
            segment_id: buffer.segmentIds.join("+"),
            sequence_number: buffer.lastSequenceNumber,
            event_type: "session.error",
            source_language: "en",
            target_language: "hi"
          }),
          message: detail,
          code: "TRANSLATION_FAILED"
        });
      })
      .finally(() => {
        this.pendingTranslations.delete(translationPromise);
      });

    this.pendingTranslations.add(translationPromise);
    await translationPromise;
  }

  private async translateBufferedTranscript(buffer: BufferedTranscript): Promise<void> {
    const transcriptEvent: TranscriptEvent = {
      ...createBaseEvent({
        session_id: buffer.sessionId,
        segment_id: buffer.segmentIds.join("+"),
        sequence_number: buffer.lastSequenceNumber,
        event_type: "transcript.final",
        source_language: "en",
        target_language: "hi"
      }),
      text: buffer.texts.join(" ").trim(),
      confidence: buffer.confidenceTotal / buffer.texts.length,
      ...(buffer.speakerLabel ? { speaker_label: buffer.speakerLabel } : {}),
      start_ms: buffer.firstStartMs,
      end_ms: buffer.lastEndMs
    };

    const translation = await this.deps.translationProvider.translateFinalSegment(transcriptEvent, {
      onDelay: (message) => {
        if (this.stopped) {
          return;
        }
        this.deps.send({
          ...createBaseEvent({
            session_id: transcriptEvent.session_id,
            segment_id: transcriptEvent.segment_id,
            sequence_number: transcriptEvent.sequence_number,
            event_type: "session.error",
            source_language: "en",
            target_language: "hi"
          }),
          message,
          code: "TRANSLATION_DELAYED"
        });
      }
    });

    if (this.stopped) {
      return;
    }

    this.deps.send(translation);

    const tts = await this.deps.ttsProvider.synthesize(translation);
    if (this.stopped || this.seenPlaybackIds.has(translation.segment_id)) {
      return;
    }

    this.seenPlaybackIds.add(translation.segment_id);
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
      playback_mode: tts.playbackMode,
      ...(translation.speaker_label ? { speaker_label: translation.speaker_label } : {}),
      ...(tts.audioBase64 ? { audio_base64: tts.audioBase64 } : {}),
      ...(tts.mimeType ? { mime_type: tts.mimeType } : {}),
      ...(tts.fallbackMessage ? { fallback_message: tts.fallbackMessage } : {})
    });
  }
}
