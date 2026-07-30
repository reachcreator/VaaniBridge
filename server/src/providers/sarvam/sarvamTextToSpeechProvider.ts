import type { TranslationEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { TextToSpeechProvider, TextToSpeechResult } from "../../types/providers";
import { SARVAM_TTS_FALLBACK_MESSAGE } from "./constants";
import { buildSarvamUrl, createSarvamHeaders, sanitizeProviderStatusMessage } from "./sarvamShared";

interface TextToSpeechResponse {
  audios?: string[];
}

interface SarvamTextToSpeechProviderOptions {
  fetchImpl?: typeof fetch;
}

function isValidBase64Audio(value: string): boolean {
  if (!value.trim()) {
    return false;
  }

  try {
    return Buffer.from(value, "base64").byteLength > 0;
  } catch {
    return false;
  }
}

function shouldFallback(status: number): boolean {
  return [401, 403, 429, 500, 503].includes(status);
}

export class SarvamTextToSpeechProvider implements TextToSpeechProvider {
  private readonly fetchImpl: typeof fetch;
  private disposed = false;
  private currentAbortController: AbortController | null = null;

  constructor(
    private readonly env: AppEnv,
    options: SarvamTextToSpeechProviderOptions = {}
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async synthesize(input: TranslationEvent): Promise<TextToSpeechResult> {
    if (this.disposed) {
      return { playbackMode: "browser", fallbackMessage: SARVAM_TTS_FALLBACK_MESSAGE };
    }

    const controller = new AbortController();
    this.currentAbortController = controller;
    const timeout = setTimeout(() => controller.abort(), this.env.SARVAM_REQUEST_TIMEOUT_MS);

    try {
      const response = await this.fetchImpl(buildSarvamUrl(this.env, "/text-to-speech"), {
        method: "POST",
        headers: {
          ...createSarvamHeaders(this.env),
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          text: input.translated_text,
          model: this.env.SARVAM_TTS_MODEL,
          target_language_code: this.env.SARVAM_TTS_LANGUAGE,
          speaker: this.env.SARVAM_TTS_SPEAKER,
          output_audio_codec: this.env.SARVAM_TTS_OUTPUT_CODEC
        }),
        signal: controller.signal
      }).finally(() => clearTimeout(timeout));

      if (!response.ok) {
        if (shouldFallback(response.status)) {
          return { playbackMode: "browser", fallbackMessage: SARVAM_TTS_FALLBACK_MESSAGE };
        }

        throw new Error(sanitizeProviderStatusMessage(response.status, "Sarvam TTS"));
      }

      const payload = await response.json() as TextToSpeechResponse;
      const audioBase64 = payload.audios?.[0]?.trim() ?? "";
      if (!isValidBase64Audio(audioBase64)) {
        return { playbackMode: "browser", fallbackMessage: SARVAM_TTS_FALLBACK_MESSAGE };
      }

      return {
        playbackMode: "audio",
        audioBase64,
        mimeType: "audio/mpeg"
      };
    } catch (error) {
      if (error instanceof Error && (error.name === "AbortError" || /fetch/i.test(error.message))) {
        return { playbackMode: "browser", fallbackMessage: SARVAM_TTS_FALLBACK_MESSAGE };
      }

      throw error;
    } finally {
      this.currentAbortController = null;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.currentAbortController?.abort();
    this.currentAbortController = null;
  }
}

export { isValidBase64Audio };
