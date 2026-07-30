import type { TranslationEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { TextToSpeechProvider } from "../../types/providers";
import { buildSarvamUrl, createSarvamHeaders } from "./sarvamShared";
import { isMaleSpeaker, isFemaleSpeaker } from "./constants";

interface TtsResponse {
  audio?: string;
  audios?: string[];
  request_id?: string;
}

export class SarvamTextToSpeechProvider implements TextToSpeechProvider {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly env: AppEnv,
    options?: { fetchImpl?: typeof fetch }
  ) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async synthesize(input: TranslationEvent) {
    // Select speaker based on speaker_label from diarization
    const speaker = this.selectSpeaker(input.speaker_label);

    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), this.env.SARVAM_REQUEST_TIMEOUT_MS);
      try {
        const res = await this.fetchImpl(buildSarvamUrl(this.env, "/text-to-speech"), {
          method: "POST",
          headers: { ...createSarvamHeaders(this.env), "Content-Type": "application/json" },
          body: JSON.stringify({
            input: input.translated_text,
            model: this.env.SARVAM_TTS_MODEL,
            speaker: speaker,
            language_code: this.env.SARVAM_TTS_LANGUAGE,
            output_codec: this.env.SARVAM_TTS_OUTPUT_CODEC,
          }),
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timeout));

        if (!res.ok) {
          return {
            playbackMode: "browser" as const,
            fallbackMessage: `TTS using ${speaker} voice (${res.status})`,
          };
        }

        const data = await res.json() as TtsResponse;
        // Sarvam returns audio in 'audios' array or 'audio' string
        const audioData = data.audios?.[0] || data.audio;
        if (audioData) {
          return { playbackMode: "audio" as const, audioBase64: audioData, mimeType: "audio/mpeg" as const };
        }
        return { playbackMode: "browser" as const, fallbackMessage: "No audio in TTS response" };
      } finally { clearTimeout(timeout); }
    } catch {
      return { playbackMode: "browser" as const, fallbackMessage: "TTS using browser fallback" };
    }
  }

  private selectSpeaker(speakerLabel: string | undefined): string {
    if (!speakerLabel) return this.env.SARVAM_TTS_SPEAKER;

    const lower = speakerLabel.toLowerCase();

    // Diarization labels from Sarvam are typically "speaker_0", "speaker_1" etc.
    // Default: speaker_0 = male (amartya), speaker_1 = female (ishita)
    if (lower.includes("speaker_0") || lower.includes("speaker 1")) {
      return this.env.SARVAM_TTS_MALE_SPEAKER;
    }
    if (lower.includes("speaker_1") || lower.includes("speaker 2")) {
      return this.env.SARVAM_TTS_FEMALE_SPEAKER;
    }

    return this.env.SARVAM_TTS_SPEAKER;
  }

  async dispose(): Promise<void> {
    // no-op
  }
}
