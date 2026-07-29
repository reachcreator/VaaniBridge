import type { AudioChunkEvent, TranscriptEvent, TranslationEvent } from "@vaanibridge/shared";

export interface SpeechToTextStreamHandlers {
  onInterim(result: TranscriptEvent): void;
  onFinal(result: TranscriptEvent): void;
  onError(error: Error): void;
}

export interface SpeechToTextStream {
  pushChunk(chunk: AudioChunkEvent): Promise<void>;
  close(): Promise<void>;
}

export interface SpeechToTextProvider {
  createStream(handlers: SpeechToTextStreamHandlers): Promise<SpeechToTextStream>;
}

export interface TranslationProvider {
  translateFinalSegment(
    input: TranscriptEvent,
    options?: {
      onDelay?(message: string): void;
    }
  ): Promise<TranslationEvent>;
  dispose(): Promise<void>;
}

export interface TextToSpeechResult {
  playbackMode: "audio" | "browser";
  audioBase64?: string;
  mimeType?: "audio/mpeg";
  fallbackMessage?: string;
}

export interface TextToSpeechProvider {
  synthesize(input: TranslationEvent): Promise<TextToSpeechResult>;
  dispose(): Promise<void>;
}
