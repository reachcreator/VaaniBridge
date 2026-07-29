import type { TranslationEvent } from "@vaanibridge/shared";

import type { AppEnv } from "../../config/env";
import type { TextToSpeechProvider, TextToSpeechResult } from "../../types/providers";

const FALLBACK_MESSAGE = "High-quality voice is unavailable. Using the browser Hindi voice.";
const ELEVENLABS_URL = "https://api.elevenlabs.io/v1/text-to-speech";

function shouldFallbackToBrowser(status: number): boolean {
  return [401, 403, 429].includes(status);
}

export class ElevenLabsTextToSpeechProvider implements TextToSpeechProvider {
  private disposed = false;
  private currentAbortController: AbortController | null = null;

  constructor(private readonly env: AppEnv) {}

  async synthesize(input: TranslationEvent): Promise<TextToSpeechResult> {
    if (this.disposed) {
      return { playbackMode: "browser", fallbackMessage: FALLBACK_MESSAGE };
    }

    const controller = new AbortController();
    this.currentAbortController = controller;

    try {
      const timeout = setTimeout(() => controller.abort(), this.env.PROVIDER_TIMEOUT_MS);
      const response = await fetch(`${ELEVENLABS_URL}/${this.env.ELEVENLABS_VOICE_ID}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": this.env.ELEVENLABS_API_KEY ?? ""
        },
        body: JSON.stringify({
          text: input.translated_text,
          model_id: this.env.ELEVENLABS_MODEL_ID,
          output_format: this.env.ELEVENLABS_OUTPUT_FORMAT,
          language_code: this.env.ELEVENLABS_LANGUAGE_CODE
        }),
        signal: controller.signal
      }).finally(() => clearTimeout(timeout));

      if (!response.ok) {
        const errorText = await response.text();
        if (shouldFallbackToBrowser(response.status) || /credit|voice|model|quota/i.test(errorText)) {
          return { playbackMode: "browser", fallbackMessage: FALLBACK_MESSAGE };
        }

        throw new Error(`ElevenLabs TTS request failed with status ${response.status}`);
      }

      const audioArrayBuffer = await response.arrayBuffer();
      if (audioArrayBuffer.byteLength === 0) {
        return { playbackMode: "browser", fallbackMessage: FALLBACK_MESSAGE };
      }

      return {
        playbackMode: "audio",
        audioBase64: Buffer.from(audioArrayBuffer).toString("base64"),
        mimeType: "audio/mpeg"
      };
    } catch (error) {
      if (error instanceof Error && (error.name === "AbortError" || error.message.includes("fetch"))) {
        return { playbackMode: "browser", fallbackMessage: FALLBACK_MESSAGE };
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

export { FALLBACK_MESSAGE as ELEVENLABS_BROWSER_FALLBACK_MESSAGE };
