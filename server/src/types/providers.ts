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
  translateFinalSegment(input: TranscriptEvent): Promise<TranslationEvent>;
}

export interface TextToSpeechProvider {
  synthesize(input: TranslationEvent): Promise<{
    audioBase64: string;
    mimeType: "audio/mpeg";
  }>;
}
