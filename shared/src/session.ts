import type {
  AudioChunkEvent,
  BaseRealtimeEvent,
  RealtimeEvent,
  SessionEnvelope,
  SessionEventType
} from "./contracts";

export const SOURCE_LANGUAGE = "en" as const;
export const TARGET_LANGUAGE = "hi" as const;

export function createBaseEvent<TType extends SessionEventType>(
  partial: Omit<BaseRealtimeEvent, "created_at" | "event_type"> & { event_type: TType }
): Omit<BaseRealtimeEvent, "created_at" | "event_type"> & { event_type: TType; created_at: string } {
  return {
    ...partial,
    created_at: new Date().toISOString()
  };
}

export function createEnvelope<TEvent extends RealtimeEvent>(
  payload: TEvent,
  type: SessionEnvelope<TEvent>["type"]
): SessionEnvelope<TEvent> {
  return { type, payload };
}

export function isAudioChunkEvent(event: RealtimeEvent): event is AudioChunkEvent {
  return event.event_type === "audio.chunk";
}
