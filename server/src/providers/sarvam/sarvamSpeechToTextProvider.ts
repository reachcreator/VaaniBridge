import { createBaseEvent, type AudioChunkEvent, type TranscriptEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { SpeechToTextProvider, SpeechToTextStream, SpeechToTextStreamHandlers } from "../../types/providers";
import {
  buildSarvamUrl,
  createSarvamHeaders,
  sanitizeProviderStatusMessage
} from "./sarvamShared";

const FLUSH_WINDOW_MS = 4000;
const INACTIVITY_FLUSH_MS = 1200;

interface BufferedChunk {
  chunk: AudioChunkEvent;
  samples: Int16Array;
}

interface SpeechToTextResponse {
  request_id?: string;
  transcript?: string;
}

interface SarvamSpeechToTextProviderOptions {
  fetchImpl?: typeof fetch;
}

function decodePcm16(base64Audio: string): Int16Array {
  const buffer = Buffer.from(base64Audio, "base64");
  const sampleCount = Math.floor(buffer.byteLength / 2);
  const samples = new Int16Array(sampleCount);
  for (let index = 0; index < sampleCount; index += 1) {
    samples[index] = buffer.readInt16LE(index * 2);
  }
  return samples;
}

function concatInt16Arrays(chunks: Int16Array[]): Int16Array {
  const totalLength = chunks.reduce((sum, item) => sum + item.length, 0);
  const merged = new Int16Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  return merged;
}

function resampleLinearPcm16(samples: Int16Array, inputSampleRate: number, outputSampleRate: number): Int16Array {
  if (inputSampleRate === outputSampleRate) {
    return samples;
  }

  const outputLength = Math.max(1, Math.round(samples.length * (outputSampleRate / inputSampleRate)));
  const output = new Int16Array(outputLength);

  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ((samples.length - 1) / Math.max(1, outputLength - 1));
    const leftIndex = Math.floor(position);
    const rightIndex = Math.min(samples.length - 1, leftIndex + 1);
    const fraction = position - leftIndex;
    const left = samples[leftIndex] ?? 0;
    const right = samples[rightIndex] ?? left;
    output[index] = Math.round(left + (right - left) * fraction);
  }

  return output;
}

function encodeWav(samples: Int16Array, sampleRate: number): Buffer {
  const headerSize = 44;
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(headerSize + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let index = 0; index < samples.length; index += 1) {
    buffer.writeInt16LE(samples[index] ?? 0, headerSize + index * 2);
  }

  return buffer;
}

function makeTranscriptEvent(
  chunk: AudioChunkEvent,
  segmentId: string,
  text: string,
  startMs: number,
  endMs: number
): TranscriptEvent {
  return {
    ...createBaseEvent({
      session_id: chunk.session_id,
      segment_id: segmentId,
      sequence_number: chunk.sequence_number,
      event_type: "transcript.final",
      source_language: "en",
      target_language: "hi"
    }),
    text,
    confidence: 1,
    start_ms: startMs,
    end_ms: endMs
  };
}

export class SarvamSpeechToTextProvider implements SpeechToTextProvider {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly env: AppEnv,
    options: SarvamSpeechToTextProviderOptions = {}
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async createStream(handlers: SpeechToTextStreamHandlers): Promise<SpeechToTextStream> {
    let bufferedChunks: BufferedChunk[] = [];
    let bufferedDurationMs = 0;
    let processedAudioMs = 0;
    let closed = false;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let chain = Promise.resolve();
    let lastTranscriptFingerprint = "";

    const flushBufferedAudio = async (): Promise<void> => {
      if (bufferedChunks.length === 0) {
        return;
      }

      const chunks = bufferedChunks;
      bufferedChunks = [];
      bufferedDurationMs = 0;

      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
      }

      const lastChunk = chunks[chunks.length - 1]?.chunk;
      if (!lastChunk) {
        return;
      }

      const mergedSamples = concatInt16Arrays(
        chunks.map((item) => resampleLinearPcm16(item.samples, item.chunk.sample_rate_hz, this.env.SARVAM_STT_SAMPLE_RATE))
      );

      const audioWav = encodeWav(mergedSamples, this.env.SARVAM_STT_SAMPLE_RATE);
      const formData = new FormData();
      formData.set("file", new Blob([new Uint8Array(audioWav)], { type: "audio/wav" }), "meeting.wav");
      formData.set("model", this.env.SARVAM_STT_MODEL);
      formData.set("language_code", this.env.SARVAM_STT_LANGUAGE);
      formData.set("mode", this.env.SARVAM_STT_MODE);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.env.SARVAM_REQUEST_TIMEOUT_MS);

      try {
        const response = await this.fetchImpl(buildSarvamUrl(this.env, "/speech-to-text"), {
          method: "POST",
          headers: createSarvamHeaders(this.env),
          body: formData,
          signal: controller.signal
        }).finally(() => clearTimeout(timeout));

        if (!response.ok) {
          throw new Error(sanitizeProviderStatusMessage(response.status, "Sarvam STT"));
        }

        const payload = await response.json() as SpeechToTextResponse;
        const transcript = payload.transcript?.trim();
        const bufferDuration = chunks.reduce((total, item) => total + item.chunk.chunk_duration_ms, 0);
        if (!transcript) {
          processedAudioMs += bufferDuration;
          return;
        }

        const startMs = processedAudioMs;
        const endMs = processedAudioMs + bufferDuration;
        processedAudioMs = endMs;
        const fingerprint = `${transcript.toLowerCase()}|${startMs}|${endMs}`;
        if (fingerprint === lastTranscriptFingerprint) {
          return;
        }

        lastTranscriptFingerprint = fingerprint;
        handlers.onFinal(
          makeTranscriptEvent(
            lastChunk,
            [lastChunk.session_id, payload.request_id ?? "sarvam", startMs, endMs, "final"].join("-"),
            transcript,
            startMs,
            endMs
          )
        );
      } catch (error) {
        const message = error instanceof Error && error.name === "AbortError"
          ? "Sarvam STT request timed out."
          : error instanceof Error
            ? error.message
            : "Sarvam STT request failed.";
        handlers.onError(new Error(message));
      }
    };

    const scheduleFlush = (): void => {
      if (flushTimer) {
        clearTimeout(flushTimer);
      }

      flushTimer = setTimeout(() => {
        chain = chain.then(async () => {
          await flushBufferedAudio();
        });
      }, INACTIVITY_FLUSH_MS);
    };

    return {
      async pushChunk(chunk: AudioChunkEvent) {
        if (closed) {
          return;
        }

        bufferedChunks.push({
          chunk,
          samples: decodePcm16(chunk.audio_base64)
        });
        bufferedDurationMs += chunk.chunk_duration_ms;

        if (bufferedDurationMs >= FLUSH_WINDOW_MS) {
          chain = chain.then(async () => {
            await flushBufferedAudio();
          });
          await chain;
          return;
        }

        scheduleFlush();
      },
      async close() {
        closed = true;
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = undefined;
        }

        chain = chain.then(async () => {
          await flushBufferedAudio();
        });
        await chain;
      }
    };
  }
}

export { encodeWav, resampleLinearPcm16 };
