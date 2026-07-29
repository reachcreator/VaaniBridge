import { describe, expect, it } from "vitest";

import { createBaseEvent, createEnvelope } from "./session";

describe("shared session helpers", () => {
  it("creates a timestamped base event", () => {
    const event = createBaseEvent({
      session_id: "session-1",
      segment_id: "segment-1",
      sequence_number: 1,
      event_type: "session.started",
      source_language: "en",
      target_language: "hi"
    });

    expect(event.created_at).toMatch(/T/);
  });

  it("wraps events in envelopes", () => {
    const envelope = createEnvelope(
      {
        session_id: "session-1",
        segment_id: "segment-1",
        sequence_number: 1,
        event_type: "session.started",
        source_language: "en",
        target_language: "hi",
        created_at: new Date().toISOString(),
        message: "Started"
      },
      "server_event"
    );

    expect(envelope.type).toBe("server_event");
  });
});
