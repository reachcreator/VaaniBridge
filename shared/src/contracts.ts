export type SessionEventType =
  | "session.started"
  | "audio.chunk"
  | "transcript.interim"
  | "transcript.final"
  | "translation.final"
  | "tts.ready"
  | "warning.low_confidence"
  | "session.paused"
  | "session.error"
  | "session.ended";

export interface BaseRealtimeEvent {
  session_id: string;
  segment_id: string;
  sequence_number: number;
  event_type: SessionEventType;
  source_language: "en";
  target_language: "hi";
  created_at: string;
}

export interface AudioChunkEvent extends BaseRealtimeEvent {
  event_type: "audio.chunk";
  audio_base64: string;
  chunk_duration_ms: number;
  sample_rate_hz: number;
}

export interface TranscriptEvent extends BaseRealtimeEvent {
  event_type: "transcript.interim" | "transcript.final";
  text: string;
  confidence: number;
  speaker_label?: string;
  start_ms: number;
  end_ms: number;
}

export interface TranslationEvent extends BaseRealtimeEvent {
  event_type: "translation.final";
  original_text: string;
  translated_text: string;
  confidence: number;
  glossary_terms: string[];
  speaker_label?: string;
}

export interface TtsReadyEvent extends BaseRealtimeEvent {
  event_type: "tts.ready";
  translated_text: string;
  playback_mode: "audio" | "browser";
  speaker_label?: string;
  audio_base64?: string;
  mime_type?: "audio/mpeg";
  fallback_message?: string;
}

export interface SessionStateEvent extends BaseRealtimeEvent {
  event_type:
    | "session.started"
    | "session.paused"
    | "session.error"
    | "session.ended"
    | "warning.low_confidence";
  message: string;
  code?: string;
}

export type RealtimeEvent =
  | AudioChunkEvent
  | TranscriptEvent
  | TranslationEvent
  | TtsReadyEvent
  | SessionStateEvent;

export interface SessionEnvelope<TEvent extends RealtimeEvent = RealtimeEvent> {
  type: "client_event" | "server_event";
  payload: TEvent;
}
