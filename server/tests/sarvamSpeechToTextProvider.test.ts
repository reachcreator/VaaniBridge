import { describe, expect, it, vi } from "vitest";

import type { AudioChunkEvent, TranscriptEvent } from "@vaanibridge/shared";

import { SarvamSpeechToTextProvider } from "../src/providers/sarvam/sarvamSpeechToTextProvider";

function makeChunk(sequenceNumber: number, sampleRateHz = 48000): AudioChunkEvent {
  const pcm = new Int16Array(sampleRateHz);
  pcm.fill(1000);

  return {
    session_id: "session-1",
    segment_id: `chunk-${sequenceNumber}`,
    sequence_number: sequenceNumber,
    event_type: "audio.chunk",
    source_language: "en",
    target_language: "hi",
    created_at: new Date().toISOString(),
    audio_base64: Buffer.from(pcm.buffer).toString("base64"),
    chunk_duration_ms: 1000,
    sample_rate_hz: sampleRateHz
  };
}

describe("SarvamSpeechToTextProvider", () => {
  it("resamples audio to 16k wav before sending to sarvam", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const formData = init?.body as FormData;
      const file = formData.get("file") as File;
      const bytes = Buffer.from(await file.arrayBuffer());

      expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
      expect(bytes.readUInt32LE(24)).toBe(16000);

      return new Response(JSON.stringify({ request_id: "req-1", transcript: "Hello world." }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });

    const finals: TranscriptEvent[] = [];
    const provider = new SarvamSpeechToTextProvider({
      SARVAM_BASE_URL: "https://api.sarvam.ai",
      SARVAM_STT_MODEL: "saaras:v3",
      SARVAM_STT_LANGUAGE: "en-IN",
      SARVAM_STT_MODE: "transcribe",
      SARVAM_STT_SAMPLE_RATE: 16000,
      SARVAM_REQUEST_TIMEOUT_MS: 1000,
      SARVAM_API_KEY: "secret"
    } as never, { fetchImpl: fetchImpl as typeof fetch });

    const stream = await provider.createStream({
      onInterim: vi.fn(),
      onFinal: (event) => {
        finals.push(event);
      },
      onError: vi.fn()
    });

    await stream.pushChunk(makeChunk(1));
    await stream.pushChunk(makeChunk(2));
    await stream.pushChunk(makeChunk(3));
    await stream.pushChunk(makeChunk(4));

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(finals).toHaveLength(1);
    expect(finals[0]?.text).toBe("Hello world.");
  });

  it("reports final transcripts without emitting interim translation candidates", async () => {
    const onInterim = vi.fn();
    const onFinal = vi.fn();
    const provider = new SarvamSpeechToTextProvider({
      SARVAM_BASE_URL: "https://api.sarvam.ai",
      SARVAM_STT_MODEL: "saaras:v3",
      SARVAM_STT_LANGUAGE: "en-IN",
      SARVAM_STT_MODE: "transcribe",
      SARVAM_STT_SAMPLE_RATE: 16000,
      SARVAM_REQUEST_TIMEOUT_MS: 1000,
      SARVAM_API_KEY: "secret"
    } as never, {
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ request_id: "req-2", transcript: "Done." }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })) as typeof fetch
    });

    const stream = await provider.createStream({
      onInterim,
      onFinal,
      onError: vi.fn()
    });

    await stream.pushChunk(makeChunk(1, 16000));
    await stream.close();

    expect(onInterim).not.toHaveBeenCalled();
    expect(onFinal).toHaveBeenCalledTimes(1);
  });
});
