import { createBaseEvent, type AudioChunkEvent, type TranscriptEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { SpeechToTextProvider, SpeechToTextStream, SpeechToTextStreamHandlers } from "../../types/providers";
import { buildSarvamUrl, createSarvamHeaders, sanitizeProviderStatusMessage } from "./sarvamShared";

const FLUSH_WINDOW_MS = 4000;
const INACTIVITY_FLUSH_MS = 1200;

interface BufferedChunk {
  chunk: AudioChunkEvent;
  samples: Int16Array;
}

interface SpeechToTextResponse {
  request_id?: string;
  transcript?: string;
  speaker_labels?: Array<{
    speaker: string;
    start: number;
    end: number;
    confidence?: number;
  }>;
}

function decodePcm16(base64Audio: string): Int16Array {
  const buffer = Buffer.from(base64Audio, "base64");
  const sampleCount = Math.floor(buffer.byteLength / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) samples[i] = buffer.readInt16LE(i * 2);
  return samples;
}

function concatInt16Arrays(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.length; }
  return merged;
}

function resampleLinearPcm16(samples: Int16Array, inputRate: number, outputRate: number): Int16Array {
  if (inputRate === outputRate) return samples;
  const outLen = Math.max(1, Math.round(samples.length * (outputRate / inputRate)));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ((samples.length - 1) / Math.max(1, outLen - 1));
    const left = Math.floor(pos);
    const right = Math.min(samples.length - 1, left + 1);
    const frac = pos - left;
    const l = samples[left] ?? 0;
    const r = samples[right] ?? l;
    out[i] = Math.round(l + (r - l) * frac);
  }
  return out;
}

function encodeWav(samples: Int16Array, sampleRate: number): Buffer {
  const headerSize = 44;
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(headerSize + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(samples[i] ?? 0, headerSize + i * 2);
  return buf;
}

function makeTranscriptEvent(chunk: AudioChunkEvent, segmentId: string, text: string, speakerLabel: string | undefined, startMs: number, endMs: number): TranscriptEvent {
  return {
    ...createBaseEvent({
      session_id: chunk.session_id, segment_id: segmentId, sequence_number: chunk.sequence_number,
      event_type: "transcript.final", source_language: "en", target_language: "hi"
    }),
    text, confidence: 1, start_ms: startMs, end_ms: endMs,
    ...(speakerLabel ? { speaker_label: speakerLabel } : {}),
  };
}

export class SarvamSpeechToTextProvider implements SpeechToTextProvider {
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly env: AppEnv, options?: { fetchImpl?: typeof fetch }) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async createStream(handlers: SpeechToTextStreamHandlers): Promise<SpeechToTextStream> {
    let buffered: BufferedChunk[] = [];
    let bufferedDurationMs = 0;
    let processedAudioMs = 0;
    let closed = false;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let chain = Promise.resolve();
    let lastFingerprint = "";

    const flush = async () => {
      if (buffered.length === 0) return;
      const chunks = buffered;
      buffered = [];
      bufferedDurationMs = 0;
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = undefined; }
      const last = chunks[chunks.length - 1]?.chunk;
      if (!last) return;

      const merged = concatInt16Arrays(chunks.map((c) => resampleLinearPcm16(c.samples, c.chunk.sample_rate_hz, this.env.SARVAM_STT_SAMPLE_RATE)));
      const wav = encodeWav(merged, this.env.SARVAM_STT_SAMPLE_RATE);
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "meeting.wav");
      form.set("model", this.env.SARVAM_STT_MODEL);
      form.set("language_code", this.env.SARVAM_STT_LANGUAGE);
      form.set("mode", this.env.SARVAM_STT_MODE);
      if (this.env.SARVAM_STT_ENABLE_DIARIZATION) {
        form.set("enable_diarization", "true");
        form.set("num_speakers", String(this.env.SARVAM_STT_DIARIZATION_SPEAKERS));
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.env.SARVAM_REQUEST_TIMEOUT_MS);
      try {
        const res = await this.fetchImpl(buildSarvamUrl(this.env, "/speech-to-text"), {
          method: "POST", headers: createSarvamHeaders(this.env), body: form, signal: controller.signal,
        }).finally(() => clearTimeout(timeout));
        if (!res.ok) throw new Error(sanitizeProviderStatusMessage(res.status, "Sarvam STT"));
        const data = await res.json() as SpeechToTextResponse;
        const text = data.transcript?.trim();
        const bufMs = chunks.reduce((t, c) => t + c.chunk.chunk_duration_ms, 0);
        if (!text) { processedAudioMs += bufMs; return; }
        const startMs = processedAudioMs;
        const endMs = processedAudioMs + bufMs;
        processedAudioMs = endMs;
        const fp = `${text.toLowerCase()}|${startMs}|${endMs}`;
        if (fp === lastFingerprint) return;
        lastFingerprint = fp;

        // Extract speaker from diarization
        let speaker: string | undefined;
        if (data.speaker_labels && data.speaker_labels.length > 0) {
          speaker = data.speaker_labels[0].speaker;
        }

        handlers.onFinal(makeTranscriptEvent(last, `${last.session_id}-sarvam-${startMs}-final`, text, speaker, startMs, endMs));
      } catch (err) {
        handlers.onError(err instanceof Error ? err : new Error("Sarvam STT failed."));
      }
    };

    return {
      async pushChunk(chunk: AudioChunkEvent) {
        if (closed) return;
        buffered.push({ chunk, samples: decodePcm16(chunk.audio_base64) });
        bufferedDurationMs += chunk.chunk_duration_ms;
        if (bufferedDurationMs >= FLUSH_WINDOW_MS) {
          chain = chain.then(async () => { await flush(); });
          await chain;
          return;
        }
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => { chain = chain.then(async () => { await flush(); }); }, INACTIVITY_FLUSH_MS);
      },
      async close() {
        closed = true;
        if (flushTimer) clearTimeout(flushTimer);
        chain = chain.then(async () => { await flush(); });
        await chain;
      },
    };
  }
}
